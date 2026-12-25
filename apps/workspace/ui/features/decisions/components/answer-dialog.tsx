'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { useIssuePeople } from '@/components/project-issue/issue-fields'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { answerDecisions, correctDecision, setReplacedDecisions } from '@/lib/project-decisions/client'
import type { DecisionAnswerRequest, DecisionBasis, DecisionView } from '@/lib/project-decisions/wire'
import { cn } from '@/lib/utils'
import { useDecisionWrite, type DecisionWrite } from '../hooks/use-decision-write'
import { useSeenDecision } from '../hooks/use-seen-decision'
import { deciderFields, deciderMissing, UNSAID, type Decider } from '../lib/decider'
import { holdingBeside } from '../lib/log'
import { useDecisionWords } from '../lib/use-decision-words'
import { AlreadyHolds, type Instead } from './already-holds'
import { AttachedDocuments } from './attached-documents'
import { STANDS_STILL } from './decision-window'
import { BasisRow, DecidedOnRow, DeciderRow, SentenceField } from './form-rows'

type Answer = Omit<DecisionAnswerRequest, 'decisionId'>

/** One decision at a time, each with the person's own press. */
export function AnswerDialog({
  open,
  projectId,
  ids,
  decisions,
  names,
  readAgain,
  onClose,
}: {
  open: boolean
  projectId: string
  /** What waited when the window opened. The count does not run away while somebody answers. */
  ids: readonly string[]
  decisions: readonly DecisionView[]
  names: readonly string[]
  readAgain: () => Promise<void>
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const [at, setAt] = useState(0)
  const [answered, setAnswered] = useState<ReadonlySet<string>>(() => new Set())
  const write = useDecisionWrite(readAgain)
  const id = ids[at]
  const decision = decisions.find((one) => one.id === id)
  const next = (): void => {
    write.forget()
    if (at + 1 < ids.length) setAt(at + 1)
    else onClose()
  }
  const answer = async (given: Answer, instead: Instead | null = null): Promise<void> => {
    if (!decision) return
    const done = await write.run(async () => {
      const revision = instead ? await replaceToo(projectId, decision, given.revision, instead) : given.revision
      return answerDecisions(projectId, { answers: [{ decisionId: decision.id, ...given, revision }] })
    })
    if (!done) return
    setAnswered((was) => new Set(was).add(decision.id))
    next()
    void readAgain()
  }
  const settled = decision !== undefined && !decision.may.answer && !answered.has(decision.id)
  return (
    <Dialog open={open} onOpenChange={(stays) => !stays && onClose()}>
      <DialogContent fullScreenOnMobile className={cn('sm:max-w-xl phone:grid-rows-[1fr]', STANDS_STILL)} onOpenAutoFocus={(event) => event.preventDefault()} data-testid="decision-answer">
        {decision && !settled ? (
          <Question key={decision.id} projectId={projectId} decision={decision} decisions={decisions} names={names} place={ids.length > 1 ? t('answer.place', { at: at + 1, count: ids.length }) : null} write={write} onAnswer={answer} onLater={ids.length > 1 ? next : null} />
        ) : (
          <div className="flex flex-col gap-6">
            <DialogTitle>{t('answer.settled')}</DialogTitle>
            <DialogDescription>{decision?.statement ?? ''}</DialogDescription>
            <Button variant="secondary" className="self-start" onClick={next} data-attr="decision-answer-go-on">
              {t('answer.goOn')}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

async function replaceToo(projectId: string, { id, replaces, may }: DecisionView, revision: number, { decisionId, part }: Instead): Promise<number> {
  const before = replaces.flatMap((link) => (link.decisionId ? [{ decisionId: link.decisionId, onlyFor: link.onlyFor }] : []))
  const appliesTo = part.trim()
  const narrowed = appliesTo && may.correct ? await correctDecision(projectId, id, { revision, appliesTo }) : { revision }
  return (await setReplacedDecisions(projectId, id, { revision: narrowed.revision, replaces: [...before, { decisionId, ...(appliesTo && { onlyFor: appliesTo }) }] })).revision
}

function Question({
  projectId,
  decision: now,
  decisions,
  names,
  place,
  write: { busy, refused },
  onAnswer,
  onLater,
}: {
  projectId: string
  decision: DecisionView
  decisions: readonly DecisionView[]
  names: readonly string[]
  place: string | null
  write: DecisionWrite
  onAnswer: (answer: Answer, instead?: Instead | null) => Promise<void>
  onLater: (() => void) | null
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const words = useDecisionWords()
  const { seen: decision } = useSeenDecision(now, refused)
  const [wrong, setWrong] = useState(false)
  const [instead, setInstead] = useState<Instead | null>(null)
  const sentence = useRef<HTMLHeadingElement>(null)
  /** The sentence has the focus, never the answer: a held Enter key confirms nothing. */
  useEffect(() => sentence.current?.focus(), [])
  if (wrong) return <Otherwise projectId={projectId} decision={now} names={names} busy={busy} refused={refused} onAnswer={onAnswer} />
  return (
    <div className="flex min-w-0 flex-col">
      <p className="text-muted-foreground h-5 text-sm tabular-nums">{place}</p>
      <div className="flex flex-1 flex-col justify-center gap-3 py-10">
        {decision.question && <p className="text-muted-foreground text-base break-words">{decision.question}</p>}
        <DialogTitle ref={sentence} tabIndex={-1} className="text-2xl leading-8 font-medium break-words outline-none!">{decision.statement}</DialogTitle>
        {[...words.replaces(decision), ...words.readBy(decision)].map((line) => (
          <p key={line} className="text-foreground text-base break-words" data-testid="decision-answer-replaces">
            {line}
          </p>
        ))}
        <DialogDescription className="text-sm leading-5">
          {words.asked(decision).join(' ')} {!decision.waitsForMe && decision.askedName && t('answer.forOther', { name: decision.askedName })}
        </DialogDescription>
        <AttachedDocuments projectId={projectId} sources={decision.sources} elsewhere />
        {decision.topic && <AlreadyHolds topic={decision.topic} holding={holdingBeside(decisions, decision)} replaced={instead} asksPart={decision.appliesTo === null} mayReplace={decision.may.replace} onReplace={setInstead} />}
      </div>
      <Arrival>{refused && <FieldError className="pb-4">{t(`refused.${refused}`)}</FieldError>}</Arrival>
      <div className="flex flex-row-reverse flex-wrap items-center gap-2 phone:flex-col phone:items-stretch">
        <BusyButton busy={busy} busyLabel={t('saving')} onClick={() => void onAnswer({ revision: decision.revision, answer: 'yes' }, instead)} className="phone:h-12 phone:text-base" data-attr="decision-answer-yes" data-testid="decision-answer-yes">
          {t('answer.yes')}
        </BusyButton>
        <div className="flex flex-1 items-center justify-between gap-2 phone:justify-around">
          {onLater ? (
            <Button variant="ghost" className="sm:-ml-5" disabled={busy} onClick={onLater} data-attr="decision-answer-later" data-testid="decision-answer-later">
              {t('answer.later')}
            </Button>
          ) : (
            <span />
          )}
          <Button variant="ghost" disabled={busy} onClick={() => setWrong(true)} data-attr="decision-answer-wrong" data-testid="decision-answer-wrong">
            {t('answer.wrong')}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Otherwise({ projectId, decision, names, busy, refused, onAnswer }: { projectId: string; decision: DecisionView; names: readonly string[]; busy: boolean; refused: string | null; onAnswer: (answer: Answer) => Promise<void> }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const people = useIssuePeople(projectId, true)
  const { seen, edits, edit, value } = useSeenDecision(decision, refused)
  const [decider, setDecider] = useState<Decider>(UNSAID)
  const [basis, setBasis] = useState<DecisionBasis | null>(null)
  const statement = value('statement')
  const words = {
    ...(edits.statement !== undefined && statement.trim() !== seen.statement && { statement: statement.trim() }),
    ...(edits.decidedOn !== undefined && edits.decidedOn !== seen.decidedOn && { decidedOn: edits.decidedOn }),
  }
  const someoneElse = decider.kind !== 'unsaid'
  const ready = statement.trim() !== '' && !deciderMissing(decider) && (someoneElse || Object.keys(words).length > 0)
  return (
    <form
      className="flex min-w-0 flex-col phone:justify-between"
      data-testid="decision-otherwise"
      onSubmit={(event) => {
        event.preventDefault()
        if (ready && !busy) void onAnswer({ revision: seen.revision, ...(someoneElse ? { answer: 'someone_else', ...deciderFields(decider, basis) } : { answer: 'yes' }), ...words })
      }}
    >
      <div className="flex flex-col">
        <DialogTitle className="text-muted-foreground h-5 text-sm font-normal">{t('answer.otherwise')}</DialogTitle>
        <DialogDescription className="sr-only">{decision.statement}</DialogDescription>
        <div className="py-8">
          <SentenceField label={t('fields.statement')} value={statement} onChange={(next) => edit({ statement: next })} testId="decision-statement-edit" />
        </div>
        <DeciderRow people={people} names={names} value={decider} onChange={setDecider} unsaidLabel={seen.decidedByName ?? undefined} />
        {decider.kind === 'outside' && <BasisRow value={basis} onChange={setBasis} />}
        <DecidedOnRow value={value('decidedOn')} onChange={(decidedOn) => edit({ decidedOn })} />
        <Arrival>{refused && <FieldError className="pt-3">{t(`refused.${refused}`)}</FieldError>}</Arrival>
      </div>
      <div className="mt-6 flex flex-row-reverse items-center justify-between gap-2 phone:flex-col phone:items-stretch">
        <BusyButton type="submit" busy={busy} busyLabel={t('saving')} disabled={!ready} className="phone:h-12 phone:text-base" data-attr="decision-otherwise-save" data-testid="decision-otherwise-save">
          {t('answer.save')}
        </BusyButton>
        <Button type="button" variant="ghost" className="sm:-ml-5" disabled={busy} onClick={() => void onAnswer({ revision: seen.revision, answer: 'no' })} data-attr="decision-answer-no" data-testid="decision-answer-no">
          {t('answer.nobody')}
        </Button>
      </div>
    </form>
  )
}
