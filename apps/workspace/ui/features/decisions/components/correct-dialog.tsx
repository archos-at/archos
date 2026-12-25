'use client'

import { useState, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { correctDecision, setReplacedDecisions } from '@/lib/project-decisions/client'
import { MAX_DECISION_REASON, MAX_DECISION_STATEMENT, type CorrectDecisionRequest, type DecisionView } from '@/lib/project-decisions/wire'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { inForce } from '../lib/log'
import { DecisionWindow } from './decision-window'
import { BasisRow, ChangesRow, DecidedOnRow, SentenceField, TextRow, TopicRow, type Changed } from './form-rows'

const textOrNothing = (text: string): string | null => text.trim() || null

const changedBy = (decision: DecisionView): Changed | null => {
  const link = decision.replaces.find(({ decisionId }) => decisionId !== null)
  return link?.decisionId ? { decisionId: link.decisionId, onlyFor: link.onlyFor ?? '' } : null
}

const sameChange = (a: Changed | null, b: Changed | null): boolean => a?.decisionId === b?.decisionId && (a?.onlyFor.trim() ?? '') === (b?.onlyFor.trim() ?? '')

/** A slip, the topic, or what it changes. Another decision is a new sentence. */
export function CorrectDialog({
  open,
  projectId,
  decision,
  decisions,
  topics,
  readAgain,
  onCorrected,
  onClose,
}: {
  open: boolean
  projectId: string
  decision: DecisionView
  decisions: readonly DecisionView[]
  topics: readonly string[]
  readAgain: () => Promise<void>
  onCorrected: (decision: DecisionView) => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const [statement, setStatement] = useState(decision.statement)
  const [topic, setTopic] = useState(decision.topic)
  const [reason, setReason] = useState(decision.reason ?? '')
  const [decidedOn, setDecidedOn] = useState(decision.decidedOn)
  const [basis, setBasis] = useState(decision.basis)
  const [teamStatement, setTeamStatement] = useState(decision.teamStatement ?? '')
  const [before] = useState(() => changedBy(decision))
  const [changes, setChanges] = useState(before)
  const { may } = decision
  const question = decision.standing === 'open'

  const corrections: Omit<CorrectDecisionRequest, 'revision'> = {
    ...(statement.trim() !== decision.statement && { statement: statement.trim() }),
    ...(textOrNothing(topic ?? '') !== decision.topic && { topic: textOrNothing(topic ?? '') }),
    ...(textOrNothing(reason) !== decision.reason && { reason: textOrNothing(reason) }),
    ...(decidedOn !== decision.decidedOn && { decidedOn }),
    ...(basis !== decision.basis && { basis }),
    ...(textOrNothing(teamStatement) !== decision.teamStatement && { teamStatement: textOrNothing(teamStatement) }),
  }
  const corrected = Object.keys(corrections).length > 0
  const relinked = !sameChange(before, changes)
  const others = decision.replaces.flatMap(({ decisionId, onlyFor }) => (decisionId && decisionId !== before?.decisionId ? [{ decisionId, onlyFor }] : []))
  const onlyFor = changes?.onlyFor.trim()

  const write = async (): Promise<DecisionView> => {
    const written = corrected ? await correctDecision(projectId, decision.id, { revision: decision.revision, ...corrections }) : decision
    if (!relinked) return written
    const replaces = [...others, ...(changes ? [{ decisionId: changes.decisionId, ...(onlyFor && { onlyFor }) }] : [])]
    return setReplacedDecisions(projectId, decision.id, { revision: written.revision, replaces })
  }
  const save = async (): Promise<void> => {
    const saved = await run(write)
    if (!saved) return
    onCorrected(saved)
    onClose()
  }
  const candidates = inForce(decisions, decision.topic).filter(({ id }) => id !== decision.id)
  const named = decision.replaces.flatMap(({ decisionId, statement: words }) =>
    decisionId && words && decisionId === before?.decisionId && !candidates.some(({ id }) => id === decisionId) ? [{ id: decisionId, statement: words }] : []
  )
  return (
    <DecisionWindow
      open={open}
      testId="decision-correct"
      title={t('correct.title')}
      save={t('correct.save')}
      busy={busy}
      refused={refused}
      dirty={corrected || relinked}
      ready={(corrected || relinked) && statement.trim() !== ''}
      onSave={() => void save()}
      onClose={onClose}
    >
      {may.correct ? (
        <SentenceField label={t('fields.statement')} value={statement} onChange={setStatement} onSubmit={() => corrected && void save()} testId="decision-statement-edit" />
      ) : (
        <p className="text-2xl leading-8 font-medium break-words">{decision.statement}</p>
      )}
      <div className="mt-8 flex flex-col">
        {may.sort && <TopicRow topics={topics} value={topic} onChange={setTopic} />}
        {may.replace && !question && <ChangesRow candidates={[...named, ...candidates]} value={changes} onChange={setChanges} />}
        {may.correct && !question && <DecidedOnRow value={decidedOn} onChange={setDecidedOn} />}
        {may.correct && !question && decision.decidedByUserId === null && <BasisRow value={basis} onChange={setBasis} />}
        {may.correct && <TextRow label={t('fields.reason')} value={reason} onChange={setReason} maxLength={MAX_DECISION_REASON} testId="decision-reason-edit" />}
        {may.correct && decision.internal && (
          <TextRow label={t('fields.teamStatement')} value={teamStatement} onChange={setTeamStatement} maxLength={MAX_DECISION_STATEMENT} testId="decision-team-edit" />
        )}
      </div>
    </DecisionWindow>
  )
}
