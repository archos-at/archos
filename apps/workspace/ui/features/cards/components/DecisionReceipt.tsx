'use client'

import { useMemo, type ReactNode } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocale, useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { formatDayRange } from '@/lib/format'
import type { ProposedChangeView } from '@/lib/proposals/types'
import type { NamedDecision } from '@/lib/project-decisions/view'
import { useServerProposal } from '../hooks/use-server-proposal'
import { proposedDecisionChange, type ProposedDecisionChange } from '../lib/decision-proposal'
import type { OperationReceiptProps } from './operation-receipts'
import { FailureReasons } from './FailureReasons'
import { ProposalReceipt } from './ProposalReceipt'

const inOneRow = (sentences: readonly string[]) => sentences.join('; ').replaceAll('.; ', '; ')

type OperationProposal = Extract<ProposedChangeView, { kind: 'operation' }>
type Answer = Extract<ProposedDecisionChange, { act: 'answer' }>['answers'][number]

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
              ['appliesTo', change.appliesTo],
              ['folder', change.folder],
              ['reason', change.reason],
              ['source', change.source?.label],
              ['quote', change.source?.quote && t('cards.decisionProposal.quoted', { text: change.source.quote })],
              ['documents', documentNames([...(change.source?.documentId ? [change.source.documentId] : []), ...(change.documentIds ?? [])])],
              ['replaces', namesOf(t, change.replaces, stored)],
              ['beside', namesOf(t, change.beside, stored)],
            ]}
          />
          {change.internal && <Note>{t('cards.decisionProposal.internal')}</Note>}
          {change.decidedByName && !change.source?.documentId && !change.documentIds?.length && <Note>{t('cards.decisionProposal.withoutProof')}</Note>}
          {!change.open && <WhenItHolds of={change} decider={decider} />}
        </>
      )
    }
    case 'decide': {
      const decider = deciderOf(change)
      return (
        <>
          <Before label="question" decision={stored.get(change.decisionId)} />
          <Sentence>{change.statement}</Sentence>
          <Facts rows={[['decidedBy', decider], ['decidedOn', change.decidedOn ? day(change.decidedOn) : null], ['reason', change.reason]]} />
          <WhenItHolds of={change} decider={decider} />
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
              ['folder', orNothing(change.folder)],
              ['reason', orNothing(change.reason)],
              ['decidedOn', orNothing(change.decidedOn && day(change.decidedOn))],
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
              ['replaces', change.replaces && (namesOf(t, change.replaces, stored) || t('cards.decisionProposal.nothing'))],
              ['replacedUntilNow', change.replaces && linksOf(t, decision?.replaces)],
              ['beside', change.beside && (namesOf(t, change.beside, stored) || t('cards.decisionProposal.nothing'))],
              ['besideUntilNow', change.beside && linksOf(t, decision?.beside)],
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
              <Answered answer={answer} stored={stored} decider={deciderOf(answer)} day={day} />
            </li>
          ))}
        </ul>
      )
  }
}

type Translate = ReturnType<typeof useTranslations>
const named = (t: Translate, { number, statement, appliesTo }: { number: number | null; statement: string | null; appliesTo?: string | null }): string =>
  t(appliesTo ? 'cards.decisionProposal.namedPart' : 'cards.decisionProposal.named', { number: number ?? '', statement: statement ?? '', part: appliesTo ?? '' })
const linksOf = (t: Translate, links: NamedDecision['replaces'] = []): string => inOneRow(links.map((link) => (link.number === null ? t('cards.decisionProposal.hidden') : named(t, link))))
const namesOf = (t: Translate, ids: readonly string[] = [], stored: ReadonlyMap<string, NamedDecision>): string =>
  inOneRow(ids.flatMap((id) => stored.get(id) ?? []).map((decision) => named(t, decision)))

const lying = (t: Translate, { documentName, state }: NamedDecision['sources'][number]): string => {
  if (documentName === null) return t('cards.decisionProposal.unseenDocument')
  if (state === 'changed') return t('cards.decisionProposal.changedDocument', { name: documentName })
  return state === 'deleted' ? t('cards.decisionProposal.goneDocument', { name: documentName }) : documentName
}

function Answered({ answer, stored, decider, day }: { answer: Answer; stored: ReadonlyMap<string, NamedDecision>; decider: string | null; day: (value: string) => string }) {
  const t = useTranslations(chatCopy)
  const decision = stored.get(answer.decisionId)
  if (!decision) return null
  const yes = answer.answer === 'yes'
  const another = answer.answer === 'someone_else'
  const stands = yes || another
  const documents = decision.sources.filter((source) => source.state !== null)
  /** What stands after the answer: null only where the answer itself takes it away. */
  const after = <T,>(given: T | null | undefined, stored: T | null) => (given === undefined && stands ? (stored ?? undefined) : given)
  const decidedOn = after(answer.decidedOn, decision.decidedOn)
  const added = (answer.replaces ?? []).flatMap((id) => stored.get(id) ?? []).filter(({ id }) => !decision.replaces.some((link) => link.decisionId === id))
  const settled = new Set([...(answer.replaces ?? []), ...(answer.beside ?? [])])
  const orNothing = (value: string | null | undefined) => (value === null ? t('cards.decisionProposal.nothing') : value)
  const quotes = decision.sources.flatMap(({ quote }) => (quote ? [t('cards.decisionProposal.quoted', { text: quote })] : [])).join(', ')
  const ends = answer.answer === 'outdated' && decision.standing === 'confirmed'
  const holdsAgain = answer.answer === 'take_back' && decision.standing === 'outdated'
  const reopened = answer.answer === 'no' && decision.standing === 'unconfirmed' && decision.question
  return (
    <>
      <p className="text-foreground text-sm font-medium">
        {another && decider
          ? t('cards.decisionProposal.answers.someone_else', { name: decider })
          : t(`cards.decisionProposal.answers.${holdsAgain ? 'held_again' : answer.answer === 'someone_else' ? 'no' : answer.answer}`)}
      </p>
      <p className="text-foreground text-sm">{named(t, decision)}</p>
      <Facts
        rows={[
          ['decidedBy', yes ? decision.decidedByName : null],
          ['decidedOn', orNothing(decidedOn && day(decidedOn))],
          ['newStatement', answer.statement],
          ['appliesTo', stands ? decision.appliesTo : null],
          ['folder', stands ? decision.folder : null],
          ['reason', stands ? decision.reason : null],
          ['source', stands ? decision.sources.flatMap(({ label }) => label ?? []).join(', ') : null],
          ['quote', stands ? quotes : null],
          [
            'replaces',
            stands
              ? inOneRow([linksOf(t, decision.replaces.filter(({ confirmed }) => confirmed || answer.replaces === undefined)), ...added.map((one) => named(t, one))].filter(Boolean))
              : null,
          ],
          ['beside', stands ? inOneRow([linksOf(t, decision.beside.filter(({ decisionId }) => !settled.has(decisionId ?? ''))), namesOf(t, answer.beside, stored)].filter(Boolean)) : null],
          ['note', answer.note ?? (answer.answer === 'still_holds' ? decision.saidOver?.note : null)],
          ['takesItsPlace', namesOf(t, answer.replacedBy ? [answer.replacedBy] : [], stored)],
          ['stillHolds', answer.answer === 'outdated' && !ends ? linksOf(t, decision.replaces.filter(({ holds }) => holds)) : null],
          ['alongside', stands ? inOneRow(decision.alongside.filter(({ decisionId }) => !settled.has(decisionId)).map((one) => named(t, one))) : null],
          ['documents', stands ? documents.map((source) => lying(t, source)).join(', ') : null],
        ]}
      />
      {another && <WhenItHolds of={answer} decider={decider} />}
      {another && decision.readByNames && <Note>{t('cards.decisionProposal.internalAfter', { names: readersAfter(decision, answer.decidedByUserId === 'me' ? t('cards.decisionProposal.youAsReader') : answer.decidedByUserId ? decider : t('cards.decisionProposal.projectLead')) })}</Note>}
      {yes && decision.readByNames && <Note>{t('cards.decisionProposal.internalTo', { names: decision.readByNames.join(', ') })}</Note>}
      {(yes ? decision.withoutProof : another && answer.decidedByName && documents.length === 0) && <Note>{t('cards.decisionProposal.withoutProof')}</Note>}
      {answer.answer === 'outdated' && <Note>{t(`cards.decisionProposal.${ends ? 'ended' : 'outdated'}`)}</Note>}
      {answer.answer === 'says_over' && <Note>{decision.asksIfOver ? t('cards.decisionProposal.saysOver', { name: decision.asksIfOver }) : t('cards.decisionProposal.saysOverUnnamed')}</Note>}
      {answer.answer === 'says_over' && decision.asksIfOver && decision.readByNames && !decision.readByNames.includes(decision.asksIfOver) && <Note>{t('cards.decisionProposal.readsWhileAsked', { name: decision.asksIfOver })}</Note>}
      {answer.answer === 'still_holds' && <Note>{decision.saidOver?.byName ? t('cards.decisionProposal.stillHolds', { name: decision.saidOver.byName }) : t('cards.decisionProposal.stillHoldsUnnamed')}</Note>}
      {answer.answer === 'unsure' && <Note>{decision.createdByName ? t('cards.decisionProposal.unsure', { name: decision.createdByName }) : t('cards.decisionProposal.unsureUnnamed')}</Note>}
      {answer.answer === 'take_back' && <Note>{t(`cards.decisionProposal.${holdsAgain ? 'heldAgain' : 'takenBack'}`)}</Note>}
      {reopened && <Note>{t('cards.decisionProposal.reopened', { question: reopened })}</Note>}
    </>
  )
}

const readersAfter = ({ questionByName, createdByName }: NamedDecision, asked: string | null): string =>
  [...new Set([questionByName, createdByName, asked].filter(Boolean))].join(', ')

function WhenItHolds({ of, decider }: { of: { decidedByUserId?: string | null }; decider: string | null }) {
  const t = useTranslations(chatCopy)
  if (of.decidedByUserId === 'me') return <Note>{t('cards.decisionProposal.holdsNow')}</Note>
  return <Note>{of.decidedByUserId && decider ? t('cards.decisionProposal.askedFirst', { name: decider }) : t('cards.decisionProposal.leadFirst')}</Note>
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

type FactKey = 'alongside' | 'appliesTo' | 'documents' | 'attached' | 'takenOff' | 'decidedBy' | 'decidedOn' | 'folder' | 'reason' | 'source' | 'quote' | 'replaces' | 'replacedUntilNow' | 'takesItsPlace' | 'stillHolds' | 'beside' | 'besideUntilNow' | 'note' | 'newStatement'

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
