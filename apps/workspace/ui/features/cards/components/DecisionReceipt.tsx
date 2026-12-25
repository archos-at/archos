'use client'

import { useMemo, type ReactNode } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { formatDayRange } from '@/lib/format'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { partTaken, type DecisionBasis, type NamedDecision } from '@/lib/project-decisions/wire'
import { useServerProposal } from '../hooks/use-server-proposal'
import { proposedDecisionChange, type ProposedDecisionChange } from '../lib/decision-proposal'
import type { OperationReceiptProps } from './operation-receipts'
import { FailureReasons } from './FailureReasons'
import { ProposalReceipt } from './ProposalReceipt'

type OperationProposal = Extract<ProposedChangeView, { kind: 'operation' }>
type Answer = Extract<ProposedDecisionChange, { act: 'answer' }>['answers'][number]
type Earlier = Extract<ProposedDecisionChange, { act: 'replaces' }>['replaces']

/** What would change in the log, in the stored sentences: nobody says yes to an id. */
export function DecisionReceipt({ proposalId, operation, input }: OperationReceiptProps) {
  const t = useTranslations(chatCopy)
  const server = useServerProposal(proposalId, 'operation')
  const { proposal } = server
  const shownOperation = proposal?.payload.operation ?? operation
  const shownInput = proposal?.payload.input ?? input
  const change = useMemo(() => proposedDecisionChange(shownOperation, shownInput), [shownOperation, shownInput])
  const stored = useMemo(() => new Map((proposal?.decisions ?? []).map((decision) => [decision.id, decision])), [proposal])
  const reading = !proposal && server.problem === null
  const unread = change?.decisionIds.some((id) => !stored.has(id)) ?? true
  const agreeable = change !== null && !unread && !reading
  const moved = change?.read.some(({ decisionId, revision }) => stored.has(decisionId) && stored.get(decisionId)!.revision !== revision) ?? false

  return (
    <ProposalReceipt
      server={server}
      eyebrow={<SectionLabel>{t(`cards.decisionProposal.eyebrow.${change?.act ?? 'correct'}`)}</SectionLabel>}
      open={
        reading ? (
          <Skeleton className="h-10 w-full" />
        ) : change && !unread ? (
          <Change change={change} stored={stored} proposal={proposal} />
        ) : (
          <p className="text-muted-foreground text-sm">{t('cards.decisionProposal.unreadable')}</p>
        )
      }
      accept={agreeable ? undefined : null}
      prompt={agreeable ? undefined : null}
      acceptBlocked={moved ? t('cards.decisionProposal.moved') : undefined}
      headline={(decided) => {
        switch (decided.status) {
          case 'applied':
          case 'partially_applied':
            return t(`cards.decisionProposal.applied.${change?.act ?? 'correct'}`)
          case 'failed':
            return t('cards.proposalReceipt.failed')
          default:
            return t('cards.decisionProposal.dismissed')
        }
      }}
      decidedBody={(decided) => (
        <>
          {change?.act === 'record' && <Sentence>{change.statement}</Sentence>}
          <FailureReasons results={decided.results} />
        </>
      )}
    />
  )
}

function Change({ change, stored, proposal }: { change: ProposedDecisionChange; stored: ReadonlyMap<string, NamedDecision>; proposal: OperationProposal | null }) {
  const t = useTranslations(chatCopy)
  const { locale } = useLocale()
  const day = (value: string) => formatDayRange(value, value, locale)
  const nameOf = (userId: string): string =>
    userId === 'me'
      ? t('cards.decisionProposal.you')
      : (proposal?.targets?.find((target) => target.type === 'member' && target.id === userId)?.name ?? t('cards.decisionProposal.someone'))
  const known = (basis?: DecisionBasis | null) => (basis ? t(`cards.decisionProposal.bases.${basis}`) : null)
  /** Taking something away is a change too, so it is said; what the change does not touch is not. */
  const orNothing = (value: string | null | undefined) => (value === null ? t('cards.decisionProposal.nothing') : value)
  const documentNames = (ids: readonly string[] = []): string =>
    ids.map((id) => proposal?.targets?.find((target) => target.type === 'document' && target.id === id)?.name ?? t('cards.decisionProposal.unseenDocument')).join(', ')
  const deciderOf = ({ decidedByUserId, decidedByName }: { decidedByUserId?: string | null; decidedByName?: string | null }) =>
    decidedByUserId ? nameOf(decidedByUserId) : (decidedByName ?? null)

  switch (change.act) {
    case 'record': {
      const decider = deciderOf(change)
      return (
        <>
          <Sentence>{change.statement}</Sentence>
          <Facts
            rows={[
              ['decidedBy', decider],
              ['decidedOn', change.decidedOn ? day(change.decidedOn) : null],
              ['basis', known(change.basis)],
              ['appliesTo', change.appliesTo],
              ['topic', change.topic],
              ['reason', change.reason],
              ['source', change.source?.label],
              ['quote', change.source?.quote && t('cards.decisionProposal.quoted', { text: change.source.quote })],
              ['documents', documentNames([...(change.source?.documentId ? [change.source.documentId] : []), ...(change.documentIds ?? [])])],
              ['replaces', <Replaced key="replaces" links={change.replaces} stored={stored} appliesTo={change.appliesTo} />, change.replaces.length > 0],
            ]}
          />
          {change.internal && <Note>{change.teamStatement ? t('cards.decisionProposal.internalWith', { text: change.teamStatement }) : t('cards.decisionProposal.internal')}</Note>}
          {!change.open && !change.byThePerson && <Note>{decider && change.decidedByUserId ? t('cards.decisionProposal.askedFirst', { name: decider }) : t('cards.decisionProposal.leadFirst')}</Note>}
        </>
      )
    }
    case 'decide': {
      const decider = deciderOf(change)
      return (
        <>
          <Before label="question" decision={stored.get(change.decisionId)} />
          <Sentence>{change.statement}</Sentence>
          <Facts rows={[['decidedBy', decider], ['decidedOn', change.decidedOn ? day(change.decidedOn) : null], ['basis', known(change.basis)], ['reason', change.reason]]} />
        </>
      )
    }
    case 'correct': {
      const before = stored.get(change.decisionId)
      return (
        <>
          <Before label="now" decision={before} />
          <Facts
            rows={[
              ['newStatement', change.statement],
              ['appliesTo', change.appliesTo === null ? t('cards.decisionProposal.wholeProject') : change.appliesTo],
              ['topic', orNothing(change.topic)],
              ['reason', orNothing(change.reason)],
              ['decidedOn', orNothing(change.decidedOn && day(change.decidedOn))],
              ['basis', orNothing(change.basis && known(change.basis))],
              ['teamStatement', orNothing(change.teamStatement)],
            ]}
          />
        </>
      )
    }
    case 'replaces': {
      const decision = stored.get(change.decisionId)
      return (
        <>
          <Before label="decision" decision={decision} />
          <Facts
            rows={[
              [
                'replaces',
                change.replaces.length > 0 ? <Replaced links={change.replaces} stored={stored} appliesTo={decision?.appliesTo} /> : t('cards.decisionProposal.nothing'),
              ],
              ['replacedUntilNow', (decision?.replaces ?? []).map((link) => (link.number === null ? t('cards.decisionProposal.hidden') : named(t, link))).join(', ') || null],
            ]}
          />
        </>
      )
    }
    case 'attach': {
      const decision = stored.get(change.decisionId)
      const off = (decision?.sources ?? []).filter((source) => change.takeOff?.includes(source.id))
      return (
        <>
          <Before label="decision" decision={decision} />
          <Facts rows={[['attached', documentNames(change.documentIds)], ['takenOff', off.map((source) => lying(t, source)).join(', ')]]} />
        </>
      )
    }
    case 'answer':
      return (
        <ul className="flex flex-col gap-3">
          {change.answers.map((answer) => (
            <li key={answer.decisionId} className="flex flex-col gap-1">
              <Answered answer={answer} decision={stored.get(answer.decisionId)} decider={deciderOf(answer)} day={day} />
            </li>
          ))}
        </ul>
      )
  }
}

type Translate = ReturnType<typeof useTranslations>
const named = (t: Translate, { number, statement, onlyFor }: { number: number | null; statement: string | null; onlyFor?: string | null }): string =>
  t(onlyFor ? 'cards.decisionProposal.namedPart' : 'cards.decisionProposal.named', { number: number ?? '', statement: statement ?? '', part: onlyFor ?? '' })

const lying = (t: Translate, { documentName, state }: NamedDecision['sources'][number]): string => {
  if (documentName === null) return t('cards.decisionProposal.unseenDocument')
  if (state === 'changed') return t('cards.decisionProposal.changedDocument', { name: documentName })
  return state === 'deleted' ? t('cards.decisionProposal.goneDocument', { name: documentName }) : documentName
}

function Answered({ answer, decision, decider, day }: { answer: Answer; decision: NamedDecision | undefined; decider: string | null; day: (value: string) => string }) {
  const t = useTranslations(chatCopy)
  if (!decision) return null
  const yes = answer.answer === 'yes'
  /** What stands after the answer: null only where the answer itself takes it away. */
  const after = <T,>(given: T | null | undefined, stored: T | null) => (given === undefined && yes ? (stored ?? undefined) : given)
  const [decidedOn, basis] = [after(answer.decidedOn, decision.decidedOn), after(answer.basis, decision.basis)]
  const orNothing = (value: string | null | undefined) => (value === null ? t('cards.decisionProposal.nothing') : value)
  const quotes = decision.sources.flatMap(({ quote }) => (quote ? [t('cards.decisionProposal.quoted', { text: quote })] : [])).join(', ')
  const reopened = answer.answer === 'no' && decision.standing === 'unconfirmed' && decision.question
  return (
    <>
      <p className="text-foreground text-sm font-medium">
        {answer.answer === 'someone_else' && decider
          ? t('cards.decisionProposal.answers.someone_else', { name: decider })
          : t(`cards.decisionProposal.answers.${answer.answer === 'yes' ? 'yes' : 'no'}`)}
      </p>
      <p className="text-foreground text-sm">{named(t, decision)}</p>
      <Facts
        rows={[
          ['decidedBy', yes ? decision.decidedByName : null],
          ['decidedOn', orNothing(decidedOn && day(decidedOn))],
          ['basis', orNothing(basis && t(`cards.decisionProposal.bases.${basis}`))],
          ['newStatement', answer.statement],
          ['appliesTo', yes ? decision.appliesTo : null],
          ['topic', yes ? decision.topic : null],
          ['reason', yes ? decision.reason : null],
          ['teamStatement', yes ? decision.teamStatement : null],
          ['source', yes ? decision.sources.flatMap(({ label }) => label ?? []).join(', ') : null],
          ['quote', yes ? quotes : null],
          [
            'replaces',
            yes
              ? decision.replaces.map((link) => (link.number === null ? t('cards.decisionProposal.hidden') : named(t, link))).join(', ') || null
              : null,
          ],
          ['alongside', yes ? decision.alongside.map((one) => named(t, { ...one, onlyFor: one.appliesTo })).join(', ') : null],
          ['documents', yes ? decision.sources.filter((source) => source.state !== null).map((source) => lying(t, source)).join(', ') : null],
        ]}
      />
      {yes && decision.internal && <Note>{t('cards.decisionProposal.staysInternal')}</Note>}
      {reopened && <Note>{t('cards.decisionProposal.reopened', { question: reopened })}</Note>}
    </>
  )
}

const Sentence = ({ children }: { children: ReactNode }) => <p className="text-foreground text-sm font-medium [overflow-wrap:anywhere]">{children}</p>
const Note = ({ children }: { children: ReactNode }) => <p className="card-caption text-muted-foreground">{children}</p>

function Before({ label, decision }: { label: 'question' | 'now' | 'decision'; decision: NamedDecision | undefined }) {
  const t = useTranslations(chatCopy)
  if (!decision) return null
  return (
    <div className="flex flex-col gap-0.5">
      <SectionLabel>{t(`cards.decisionProposal.before.${label}`)}</SectionLabel>
      <p className="text-foreground text-sm [overflow-wrap:anywhere]">{named(t, decision)}</p>
    </div>
  )
}

function Replaced({ links, stored, appliesTo }: { links: Earlier; stored: ReadonlyMap<string, NamedDecision>; appliesTo: string | null | undefined }) {
  const t = useTranslations(chatCopy)
  return links.flatMap(({ decisionId, onlyFor }) => {
    const earlier = stored.get(decisionId)
    return earlier ? [named(t, { ...earlier, onlyFor: partTaken(onlyFor, appliesTo, earlier) })] : []
  }).join(', ')
}

type FactKey = 'alongside' | 'appliesTo' | 'documents' | 'attached' | 'takenOff' | 'decidedBy' | 'decidedOn' | 'basis' | 'topic' | 'reason' | 'source' | 'quote' | 'replaces' | 'replacedUntilNow' | 'newStatement' | 'teamStatement'

function Facts({ rows }: { rows: readonly (readonly [key: FactKey, value: ReactNode, shown?: boolean])[] }) {
  const t = useTranslations(chatCopy)
  const filled = rows.filter(([, value, shown = true]) => shown && value !== null && value !== undefined && value !== '')
  if (filled.length === 0) return null
  return (
    <dl className="card-caption text-muted-foreground flex flex-col gap-0.5">
      {filled.map(([key, value]) => (
        <div key={key} className="flex flex-col gap-0.5 sm:flex-row sm:gap-x-1.5">
          <dt className="shrink-0 font-medium">{t(`cards.decisionProposal.facts.${key}`)}</dt>
          <dd className="min-w-0 [overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
