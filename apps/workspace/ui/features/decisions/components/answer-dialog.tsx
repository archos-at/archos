'use client'

import { toast } from 'sonner'
import { useEffect, useRef, useState, type JSX, type RefObject } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { useIssuePeople } from '@/components/project-issue/issue-fields'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { answerDecisions } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/view'
import type { DecisionAnswerRequest } from '@/lib/project-decisions/wire'
import { cn } from '@/lib/utils'
import { useDecisionWrite, type DecisionWrite } from '../hooks/use-decision-write'
import { useSeenDecision } from '../hooks/use-seen-decision'
import { deciderFields, deciderOf, deciderMissing, holdsWhen, UNSAID, type Decider } from '../lib/decider'
import { sameMatter, stillReplacing } from '../lib/log'
import { LEAD, readersAfter, YOU } from '../lib/readers'
import { useDecisionWords } from '../lib/use-decision-words'
import { AfterAnswers } from './after-answers'
import { AlreadyHolds } from './already-holds'
import { AttachedDocuments } from './attached-documents'
import { STANDS_STILL } from './decision-window'
import { StillHolds } from './still-holds'
import { DecidedOnRow, DeciderRow, SentenceField } from './form-rows'
import { Statement } from './statement'
import { WhichHolds } from './which-holds'

type Answer = Omit<DecisionAnswerRequest, 'decisionId'>

const stillBeside = ({ alongside }: DecisionView, chosen: string | null): DecisionView['alongside'][number] | null => alongside.find(({ decisionId }) => decisionId === chosen) ?? null

export type AnswerStart = 'read' | 'yes' | 'wrong'

/** One decision at a time, each with the person's own press. */
export function AnswerDialog({
  open,
  projectId,
  ids,
  start = 'read',
  decisions,
  names,
  leads,
  readAgain,
  onInstead,
  onOutOfSight,
  onTakeBack,
  onClose,
}: {
  open: boolean
  projectId: string
  /** What waited when the window opened. The count does not run away while somebody answers. */
  ids: readonly string[]
  start?: AnswerStart
  decisions: readonly DecisionView[]
  names: readonly string[]
  leads: boolean
  readAgain: () => Promise<void>
  onInstead: ((outdated: DecisionView) => void) | null
  onOutOfSight: (decision: DecisionView) => void
  onTakeBack: (decision: DecisionView) => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const words = useDecisionWords()
  const [at, setAt] = useState(0)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set())
  const shown = useRef(false)
  const confirmed = useRef<DecisionView[]>([])
  const outdated = useRef<{ over: DecisionView; holdOn: DecisionView['replaces'] }[]>([])
  const [finished, setFinished] = useState<'reading' | 'read' | null>(null)
  const given = useRef(0)
  const write = useDecisionWrite(readAgain)
  const id = ids[at]
  const decision = decisions.find((one) => one.id === id)
  const leave = (): void => {
    const count = confirmed.current.length
    const [only] = confirmed.current
    if (count > 0) toast.success(t('answer.confirmed', { count }), count === 1 ? { action: { label: t('answer.takeBack'), onClick: () => onTakeBack(only) } } : undefined)
    const [first] = outdated.current
    if (first) {
      const holdOn = outdated.current.flatMap((one) => one.holdOn.flatMap(({ statement }) => (statement === null ? [] : [t('quoted', { statement })])))
      toast.success(t('answer.noLonger', { count: outdated.current.length, statements: words.listed(outdated.current.map(({ over }) => t('quoted', { statement: over.statement }))) }), {
        ...(holdOn.length > 0 && { description: t('answer.holdsOn', { count: holdOn.length, statements: words.listed(holdOn) }) }),
        ...(outdated.current.length === 1 && onInstead && { action: { label: t('answer.instead'), onClick: () => onInstead(first.over) } }),
      })
    }
    onClose()
  }
  const next = (): void => {
    write.forget()
    if (at + 1 < ids.length) setAt(at + 1)
    else if (ids.length > 1 && given.current > 0) {
      setFinished('reading')
      void readAgain().finally(() => setFinished('read'))
    } else leave()
  }
  const answer = async (said: Answer): Promise<void> => {
    if (!decision) return
    const done = await write.run(() => answerDecisions(projectId, { answers: [{ decisionId: decision.id, ...said }] }))
    if (!done) return
    given.current += 1
    if (done.answered.some((one) => one.decision === null && one.refused === null)) {
      toast.success(t('answer.outOfSight'))
      onOutOfSight(decision)
    }
    if (said.answer === 'still_holds') toast.success(t('stillHolds', { statement: decision.statement }))
    else confirmed.current.push(...done.answered.flatMap((one) => (one.decision?.standing === 'confirmed' && one.decision.may.takeBack ? [one.decision] : [])))
    const [after] = done.answered
    if (said.answer === 'someone_else' && after?.decision?.standing === 'unconfirmed' && after.decision.askedName) toast.success(t('nowAsked', { name: after.decision.askedName }))
    if (said.answer === 'unsure') toast.success(t('answer.sentBack', { name: decision.createdByName ?? t('told.someone') }))
    outdated.current.push(...done.answered.flatMap((one) => (one.decision?.standing === 'outdated' ? [{ over: one.decision, holdOn: decision.replaces.filter(({ holds }) => holds) }] : [])))
    setAnswered((was) => new Set(was).add(decision.id))
    next()
    void readAgain()
  }
  const settled = decision !== undefined && !decision.may.answer && !decision.may.putRight && !decision.may.stillHolds && !answered.has(decision.id)
  return (
    <Dialog open={open} onOpenChange={(stays) => !stays && (finished ? onClose() : leave())}>
      <DialogContent fullScreenOnMobile className={cn('sm:max-w-xl phone:grid-rows-[1fr]', STANDS_STILL)} onOpenAutoFocus={(event) => {
          event.preventDefault()
          shown.current = true
          const panel = event.currentTarget as HTMLElement
          ;(panel.querySelector<HTMLElement>('textarea, h2[tabindex]') ?? panel).focus()
        }} data-testid="decision-answer">
        {finished ? (
          <AfterAnswers
            projectId={projectId}
            answered={given.current}
            waiting={decisions.filter((one) => ids.includes(one.id) && one.waitsForMe && one.returnedAt === null).length}
            settled={[...confirmed.current, ...outdated.current.map(({ over }) => over)]}
            decisions={decisions}
            reading={finished === 'reading'}
            readAgain={readAgain}
            onInstead={onInstead}
            onHoldsAgain={onTakeBack}
            onClose={onClose}
          />
        ) : decision && !settled ? (
          <Question key={decision.id} start={start} onLeave={leave} shown={shown} projectId={projectId} decision={decision} names={names} leads={leads} decisions={decisions} place={ids.length > 1 ? t('answer.place', { at: at + 1, count: ids.length }) : null} write={write} onAnswer={answer} onLater={ids.length > 1 ? next : null} />
        ) : (
          <div className="flex flex-col gap-6">
            <DialogTitle>{t('answer.settled')}</DialogTitle>
            <DialogDescription>{decision && <Statement of={decision} />}</DialogDescription>
            <Button variant="secondary" className="self-start" onClick={next} data-attr="decision-answer-go-on">
              {t('answer.goOn')}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Question({
  start,
  onLeave,
  shown,
  projectId,
  decision: now,
  names,
  leads,
  decisions,
  place,
  write: { busy, refused },
  onAnswer,
  onLater,
}: {
  start: AnswerStart
  onLeave: () => void
  shown: RefObject<boolean>
  projectId: string
  decision: DecisionView
  names: readonly string[]
  leads: boolean
  decisions: readonly DecisionView[]
  place: string | null
  write: DecisionWrite
  onAnswer: (answer: Answer) => Promise<void>
  onLater: (() => void) | null
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const words = useDecisionWords()
  const { seen: decision } = useSeenDecision(now, refused)
  const [wrong, setWrong] = useState(start === 'wrong')
  const [chosen, choose] = useState<string | null>(null)
  const instead = stillBeside(decision, chosen)?.decisionId ?? null
  const sentence = useRef<HTMLHeadingElement>(null)
  /** The sentence has the focus, never the answer: a held Enter key confirms nothing. */
  useEffect(() => {
    if (shown.current) sentence.current?.focus()
  }, [shown])
  const [asked, setAsked] = useState<Answer | null>(start === 'yes' ? { revision: decision.revision, answer: 'yes', ...stillReplacing(decision) } : null)
  const beside = (given: Answer): ReturnType<typeof sameMatter> =>
    !given.replaces?.length && decision.may.replace && decision.replaces.every(({ confirmed }) => !confirmed) ? sameMatter(decisions, { ...decision, statement: given.statement ?? decision.statement }) : []
  const settle = (given: Answer, confirms: boolean): Promise<void> | void => (confirms && beside(given).length > 0 ? setAsked(given) : onAnswer(given))
  const pick = async (replaced: string | null): Promise<void> => {
    if (asked) await onAnswer({ ...asked, ...(replaced ? { replaces: [replaced] } : { beside: beside(asked).map(({ id }) => id) }) })
    setAsked(null)
  }
  const which = asked && <WhichHolds statement={asked.statement ?? decision.statement} already={beside(asked)} busy={busy} onPick={(replaced) => void pick(replaced?.id ?? null)} onBack={() => (start === 'yes' ? onLeave() : setAsked(null))} />
  if (decision.saidOver) return <StillHolds decision={decision} place={place} sentence={sentence} busy={busy} refused={refused} onAnswer={(answer) => void onAnswer({ revision: decision.revision, answer })} onLater={onLater} />
  if (wrong) {
    return (
      <>
        {which}
        <div className={asked ? 'hidden' : 'contents'}>
          <Otherwise projectId={projectId} decision={now} decisions={decisions} names={names} leads={leads} chosen={chosen} busy={busy} refused={refused} onAnswer={settle} />
        </div>
      </>
    )
  }
  return (
    <>
      {which}
      <div className={asked ? 'hidden' : 'flex min-w-0 flex-col'}>
        <p className="text-muted-foreground h-5 text-sm tabular-nums">{place}</p>
        <div className="arrives flex flex-1 flex-col justify-center gap-3 py-10">
          {decision.question && <p className="text-muted-foreground text-base break-words">{decision.question}</p>}
          <DialogTitle ref={sentence} tabIndex={-1} className="text-2xl leading-8 font-medium break-words outline-none!">
            <Statement of={decision} />
          </DialogTitle>
          {[...words.replaces(decision, decisions), ...words.readBy(decision)].map((line) => (
            <p key={line} className="text-foreground text-base break-words" data-testid="decision-answer-replaces">
              {line}
            </p>
          ))}
          <DialogDescription className="text-sm leading-5">
            {words.asked(decision).join(' ')} {!decision.waitsForMe && !decision.returnedAt && decision.askedName && t('answer.forOther', { name: decision.askedName })}
          </DialogDescription>
          <AttachedDocuments projectId={projectId} sources={decision.sources} back={null} />
          <AlreadyHolds beside={decision.alongside} appliesTo={decision.appliesTo} mayReplace={decision.may.replace} replaced={instead} onReplace={choose} />
        </div>
        <Arrival>{refused && <FieldError className="pb-4">{t(`refused.${refused}`)}</FieldError>}</Arrival>
        <div className="flex flex-row-reverse flex-wrap items-center gap-2 phone:flex-col phone:items-stretch">
          <BusyButton busy={busy} busyLabel={t('saving')} onClick={() => void settle({ revision: decision.revision, answer: 'yes', ...stillReplacing(decision), ...(instead && { replaces: [instead] }) }, true)} className="phone:h-12 phone:text-base" data-attr="decision-answer-yes" data-testid="decision-answer-yes">
            {t('answer.yes')}
          </BusyButton>
          <div className="flex flex-1 items-center justify-between gap-2 phone:justify-around">
            {onLater ? (
              <Button variant="ghost" className="sm:-ml-5 phone:px-2" disabled={busy} onClick={onLater} data-attr="decision-answer-later" data-testid="decision-answer-later">
                {t('answer.later')}
              </Button>
            ) : (
              <span className="phone:hidden" />
            )}
            {decision.may.unsure && (
              <Button variant="ghost" className="phone:px-2" disabled={busy} onClick={() => void onAnswer({ revision: decision.revision, answer: 'unsure' })} data-attr="decision-answer-unsure" data-testid="decision-answer-unsure">
                {t('answer.unsure')}
              </Button>
            )}
            <Button variant="ghost" className="phone:px-2" disabled={busy} onClick={() => setWrong(true)} data-attr="decision-answer-wrong" data-testid="decision-answer-wrong">
              {t('answer.wrong')}
            </Button>
          </div>
        </div>
      </div>
    </>
  )
}

function Otherwise({
  projectId,
  decision,
  decisions,
  names,
  leads,
  chosen,
  busy,
  refused,
  onAnswer,
}: {
  projectId: string
  decision: DecisionView
  decisions: readonly DecisionView[]
  names: readonly string[]
  leads: boolean
  chosen: string | null
  busy: boolean
  refused: string | null
  onAnswer: (answer: Answer, confirms: boolean) => Promise<void> | void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const people = useIssuePeople(projectId, true)
  const { seen, edits, edit, value } = useSeenDecision(decision, refused)
  const said = useDecisionWords()
  const mayOnlyPutRight = !seen.may.answer
  const [first] = useState<Decider>(() => (mayOnlyPutRight ? deciderOf(seen) : UNSAID))
  const [decider, setDecider] = useState(first)
  const statement = value('statement')
  const words = {
    ...(edits.statement !== undefined && statement.trim() !== seen.statement && { statement: statement.trim() }),
    ...(edits.decidedOn !== undefined && edits.decidedOn !== seen.decidedOn && { decidedOn: edits.decidedOn }),
  }
  const someoneElse = decider.kind !== 'unsaid'
  const replaced = stillBeside(seen, chosen)
  const when = someoneElse ? holdsWhen(decider, leads) : 'holdsNow'
  const confirms = when === 'holdsNow'
  const holds = t(`record.${when}`, { name: decider.kind === 'member' ? decider.name : '' })
  const me = people.people.find(({ you }) => you)
  const asked = decider.kind === 'member' ? (decider.you ? YOU : decider.name) : leads ? YOU : LEAD
  const readers = seen.internal && someoneElse && !deciderMissing(decider) ? readersAfter(seen, asked, me?.name) : []
  const readBy = readers.map((one) => (one === YOU ? t('answer.you') : one === LEAD ? t('answer.lead') : one))
  const thenRead = readBy.length > 0 ? [readers.includes(YOU) ? t('answer.thenRead', { names: said.listed(readBy) }) : t('answer.thenReadWithoutYou', { count: readBy.length, names: said.listed(readBy) })] : []
  const ready = statement.trim() !== '' && !deciderMissing(decider) && (mayOnlyPutRight ? someoneElse && (decider !== first || Object.keys(words).length > 0) : someoneElse || Object.keys(words).length > 0)
  return (
    <form
      className="flex min-w-0 flex-col phone:justify-between"
      data-testid="decision-otherwise"
      onSubmit={(event) => {
        event.preventDefault()
        if (ready && !busy) void onAnswer({ revision: seen.revision, ...(someoneElse ? { answer: 'someone_else', ...deciderFields(decider) } : { answer: 'yes' }), ...(confirms && { ...stillReplacing(seen), ...(replaced && { replaces: [replaced.decisionId] }) }), ...words }, confirms)
      }}
    >
      <div className="flex flex-col">
        <DialogTitle className="text-muted-foreground h-5 text-sm font-normal">{t('answer.otherwise')}</DialogTitle>
        <DialogDescription className="sr-only">
          <Statement of={decision} />
        </DialogDescription>
        <div className="py-8">
          <SentenceField label={t('fields.statement')} value={statement} onChange={(next) => edit({ statement: next })} testId="decision-statement-edit" autoFocus />
        </div>
        <DeciderRow people={people} names={names} value={decider} onChange={setDecider} unsaidLabel={seen.decidedByName ?? undefined} />
        <DecidedOnRow value={value('decidedOn')} onChange={(decidedOn) => edit({ decidedOn })} />
        <p className="text-muted-foreground border-t pt-3 text-sm" data-testid="decision-otherwise-holds">
          {[holds, ...said.replaces(seen, decisions), ...(replaced ? [!confirms ? t('record.bothHold') : t('told.replaces', { statement: replaced.statement })] : []), ...thenRead].join(' ')}
        </p>
        <Arrival>{refused && <FieldError className="pt-3">{t(`refused.${refused}`)}</FieldError>}</Arrival>
      </div>
      <div className="mt-6 flex flex-row-reverse items-center justify-between gap-2 phone:flex-col phone:items-stretch">
        <BusyButton type="submit" busy={busy} busyLabel={t('saving')} disabled={!ready} className="phone:h-12 phone:text-base" data-attr="decision-otherwise-save" data-testid="decision-otherwise-save">
          {t('answer.save')}
        </BusyButton>
        <div className="flex items-center phone:flex-col phone:items-stretch">
          <Button type="button" variant="ghost" className="sm:-ml-5" disabled={busy} onClick={() => void onAnswer({ revision: seen.revision, answer: 'no' }, false)} data-attr="decision-answer-no" data-testid="decision-answer-no">
            {t('answer.nobody')}
          </Button>
          {!mayOnlyPutRight && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void onAnswer({ revision: seen.revision, answer: 'outdated' }, false)} data-attr="decision-answer-outdated" data-testid="decision-answer-outdated">
              {t('answer.outdated')}
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}
