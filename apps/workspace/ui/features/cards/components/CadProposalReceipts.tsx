'use client'

import { useEffect, useRef, type JSX } from 'react'
import { CircleHelp, FolderInput } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import { SectionLabel } from '@/components/ui/section-label'
import { Spinner } from '@/components/ui/spinner'
import { Skeleton } from '@/components/ui/skeleton'
import {
  areUnlikeSettings,
  ChangeBody,
  ChangeDetails,
  ChangeDrawing,
  ChangeLead,
  FiledCoverage,
  NotPictured,
  STATE_LINE,
  commonAction,
  closedOf,
  onlyRuns,
  problemOf,
  useCadChange,
  useCadWork,
  useChangeSelection,
  useElementWords,
  useHighlightEndsWithCard,
  useMarkPressed,
  type ChangeOnCard,
} from '@/features/cad'
import { useChatStore } from '@/features/chat/store'
import { useHtmlViewAsk } from '@/features/html-views/view-host'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { chatCopy } from '@/i18n/namespaces/chat'
import { UNLICENSED_MESSAGE } from '@/lib/cad/wire'
import { CLAUSE_JOIN } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ProposalOfKind } from '../hooks/use-server-proposal'
import { useServerProposal } from '../hooks/use-server-proposal'
import { useHeightGlide } from '@/components/motion/height-glide'
import { usePartsGlide } from '../hooks/use-parts-glide'
import { usePressedUntilRead } from '../hooks/use-pressed-until-read'
import { useTurnAfterApply } from '../hooks/use-turn-after-apply'
import { useStateInView } from '../hooks/use-state-in-view'
import { filingAnswerOf, filingOf, proposedChangeOf } from '../lib/cad-proposal'
import type { OperationReceiptProps } from './operation-receipts'
import { ProposalReceipt } from './ProposalReceipt'
import { OperationReceipt } from './ProposalReceipts'
import { ProposalShell } from './ProposalShell'

const CARD_WIDTH =
  'relative max-w-[29rem] max-sm:in-data-answer-body:-mx-4 max-sm:in-data-answer-body:max-w-none max-sm:in-data-answer-body:*:data-[slot=card]:rounded-none max-sm:in-data-answer-body:*:data-[slot=card]:bg-transparent max-sm:in-data-answer-body:*:data-[slot=card]:py-0'
const ACCEPT_LABEL = {
  create: 'change.acceptCreate',
  modify: 'change.accept',
  delete: 'change.acceptDelete',
} as const

const RUN_LABEL = {
  steps: { accept: 'change.acceptSteps', working: 'change.runningSteps' },
  publish: { accept: 'change.acceptPublish', working: 'change.publishing' },
} as const

export function CadChangeReceipt(props: OperationReceiptProps): JSX.Element {
  const change = proposedChangeOf(props.input)
  return change ? <ChangeProposal {...props} {...change} /> : <OperationReceipt {...props} />
}

function ChangeProposal({
  proposalId,
  projectId,
  changeId,
}: OperationReceiptProps & { projectId: string; changeId: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { change, problem, reload } = useCadChange(projectId, changeId)
  const live = useServerProposal(proposalId, 'operation', () => void reload())
  const server = usePressedUntilRead(live, change?.status !== 'previewed')
  useMarkPressed(changeId, server.busy?.action === 'apply')
  const selection = useChangeSelection(changeId, change)
  const inChat = useHtmlViewAsk() !== null
  const sendInChat = useChatStore((state) => state.sendOrPrefill)
  const status = server.proposal?.status ?? 'proposed'
  useTurnAfterApply(changeId, {
    isPressed: inChat && server.busy?.action === 'apply',
    isApplied: change?.status === 'applied',
    text: t('change.appliedTurn', { title: change?.title ?? '' }),
  })
  const decided = status !== 'proposed' && status !== 'dismissed'

  const refused = server.problem ? problemOf(server.failure) : null
  useEffect(() => {
    if (refused) void reload()
  }, [refused, reload])

  const withdrawn = change ? closedOf(change) : null
  const ended = withdrawn ?? (change?.status === 'previewed' && status === 'dismissed' ? status : null)
  const closed = ended && !(decided && change?.status === 'previewed') ? ended : null
  const gone = server.problem === 'load' && refused === 'gone' && (change ? change.status === 'previewed' : problem === 'gone')
  const stage = decided && change?.status === 'previewed' ? 'applying' : change?.status
  useHighlightEndsWithCard(projectId, changeId, decided || closed !== null || gone || (change !== null && change.status !== 'previewed'))
  const state = change && (closed ?? `${stage}:${change.revertedBy !== null}`)
  const card = useRef<HTMLDivElement>(null)
  useHeightGlide(card, state)
  useStateInView(card, state)
  usePartsGlide(card, state)
  if (closed || gone)
    return (
      <div ref={card} className={CARD_WIDTH}>
        <ClosedLine>{t(closed ? `change.${closed}` : 'problems.gone')}</ClosedLine>
      </div>
    )

  if (change && (decided || change.status !== 'previewed')) {
    const told =
      change.status !== 'previewed'
        ? change
        : status === 'failed'
          ? { ...change, status: 'refused' as const, outcome: NOT_STARTED }
          : { ...change, status: 'applying' as const, changes: selection.kept, leftOutByPerson: [...selection.without] }
    return (
      <div ref={card} className={CARD_WIDTH}>
        <ProposalShell tone="pending">
          <ChangeBody change={told} onAsk={inChat ? sendInChat : undefined} onChanged={reload} />
          <ChangeDetails change={told} />
        </ProposalShell>
      </div>
    )
  }
  const unreadable = change === null && problem !== null
  const empty = change?.changes.length === 0
  const refusal =
    refused && server.problem !== 'load' && server.refusalCode !== 'TEMPORARY_CONVERSATION'
      ? t(`problems.${refused}`)
      : null
  const applying = server.busy?.action === 'apply'
  const chosen =
    server.proposal?.canDecide && !applying && !empty ? selection : undefined
  const elements = words.counted(selection.counted, selection.elements)
  const runs = change && onlyRuns(change)
  const action = commonAction(selection.kept.filter((row) => !row.follows))
  return (
    <div ref={card} className={CARD_WIDTH}>
      <ProposalReceipt
        server={server}
        oneButton
        pinnedDecision
        atDecision={change && !empty && <NotPictured change={change} rows={selection.kept} />}
        refusal={refusal}
        lead={change && <ChangeLead change={change} selection={applying ? selection : chosen} onAsk={inChat ? sendInChat : undefined} />}
        open={
          change ? (
            <ChangeDrawing change={change} selection={applying ? selection : chosen} />
          ) : unreadable ? (
            <p className="text-sm">{t(`problems.${problem}`)}</p>
          ) : (
            <div role="status" aria-label={t('change.loading')} className="flex flex-col gap-2">
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-56 w-full" />
            </div>
          )
        }
        accept={
          !change || empty
            ? null
            : {
                label: runs
                  ? t(RUN_LABEL[runs].accept)
                  : selection.kept.length > 0 && (action === null || selection.elements === 0 || areUnlikeSettings(selection.kept))
                    ? t(selection.elements > 0 && change.unrehearsed.length === 0 ? 'change.acceptMixed' : 'change.acceptAll', { elements })
                    : t(ACCEPT_LABEL[action ?? 'modify'], { elements }),
                working: t(runs ? RUN_LABEL[runs].working : 'change.accepting'),
                body: selection.takenOut > 0 ? { without: [...selection.without] } : undefined,
              }
        }
        acceptBlocked={
          change && !empty && selection.kept.length === 0 ? t('change.nothingLeft') : undefined
        }
        prompt={null}
        headline={(proposal) =>
          t(proposal.status === 'dismissed' ? 'change.dismissed' : 'change.decided')
        }
        after={change && <ChangeDetails change={change} selection={chosen} />}
      />
    </div>
  )
}

const NOT_STARTED = { error: { code: 'unavailable', message: '', changed: 'none' } } satisfies ChangeOnCard['outcome']

const FILING_GLYPH = {
  incomplete: <CircleHelp className="text-warning mt-0.5 size-4 shrink-0" aria-hidden />,
  running: <Spinner size="sm" className="text-muted-foreground mt-0.5 shrink-0" aria-hidden />,
  failed: undefined,
  filed: undefined,
} as const

const ClosedLine = ({ children }: { children: string }): JSX.Element => (
  <p className={cn(STATE_LINE, 'text-muted-foreground text-sm')} role="status" data-card-state="" data-testid="cad-change-closed">
    {children}
  </p>
)

export function CadPublishReceipt({ proposalId, input }: OperationReceiptProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const tChat = useTranslations(chatCopy)
  const server = useServerProposal(proposalId, 'operation')
  const { proposal } = server
  const answered = filingAnswerOf(proposal?.results?.[0]?.keptAnswer)
  const callId = answered?.status === 'running' ? answered.callId : null
  const { work, problem: lost } = useCadWork(filingOf(proposal?.payload.input ?? input).projectId, callId)
  const filing = work ?? answered
  const filed = filing?.status === 'filed' ? filing.document : null
  const state =
    filed?.complete === false
      ? 'incomplete'
      : filing?.status === 'running' || filing?.status === 'failed'
        ? filing.status
        : 'filed'
  return (
    <ProposalReceipt
      server={server}
      eyebrow={<SectionLabel>{t('title')}</SectionLabel>}
      title={t('header.file')}
      open={
        <FilingPlace
          input={proposal?.payload.input ?? input}
          targets={proposal?.targets}
        />
      }
      headline={(proposal) =>
        proposal.status === 'dismissed'
          ? tChat('cards.operationProposal.dismissed')
          : proposal.status === 'failed'
            ? proposal.results?.some(({ ok, reason }) => !ok && reason === UNLICENSED_MESSAGE)
              ? t('problems.unlicensed')
              : tChat('cards.proposalReceipt.failed')
            : filing?.status === 'failed' && filing.reason === 'unlicensed'
              ? t('problems.unlicensed')
              : t(`work.${state}`)
      }
      decidedTone={
        proposal?.status === 'applied' && state !== 'filed'
          ? state === 'failed'
            ? 'dismissed'
            : 'pending'
          : undefined
      }
      leadingIcon={proposal?.status === 'applied' ? FILING_GLYPH[state] : undefined}
      decidedBody={() =>
        filed ? (
          <FiledCoverage coverage={filed.coverage} />
        ) : lost ? (
          <p className="text-sm">{t('work.unsure')}</p>
        ) : null
      }
    />
  )
}

function FilingPlace({
  input,
  targets,
}: {
  input: Record<string, unknown>
  targets: ProposalOfKind<'operation'>['targets']
}): JSX.Element | null {
  const { projectId, folderId } = filingOf(input)
  const nameOf = (id: string | null): string | null =>
    id ? (targets?.find((target) => target.id === id)?.name ?? null) : null
  const place = [nameOf(projectId), nameOf(folderId)].filter(Boolean).join(CLAUSE_JOIN)
  return place ? <FactLine icon={FolderInput}>{place}</FactLine> : null
}
