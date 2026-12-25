'use client'

import { useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useIssuePeople } from '@/components/project-issue/issue-fields'
import { Checkbox } from '@/components/ui/checkbox'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { decideQuestion, recordDecision } from '@/lib/project-decisions/client'
import { MAX_DECISION_REASON, MAX_DECISION_STATEMENT, type DecisionBasis, type DecisionView } from '@/lib/project-decisions/wire'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { deciderFields, deciderMissing, UNSAID, type Decider } from '../lib/decider'
import { inForce, namesOutside } from '../lib/log'
import { DecisionWindow } from './decision-window'
import { BasisRow, ChangesRow, DecidedOnRow, DeciderRow, FormRow, SentenceField, TextRow, TopicRow, type Changed } from './form-rows'

/** Something new, the answer to an open question, or the sentence that takes an earlier one's place. */
export type Recording = { kind: 'new' } | { kind: 'answer'; question: DecisionView } | { kind: 'change'; earlier: DecisionView }

interface Draft {
  statement: string
  decider: Decider
  topic: string | null
  changes: Changed | null
  basis: DecisionBasis | null
  decidedOn: string | null
  reason: string
  internal: boolean
  teamStatement: string
}

const draftOf = (recording: Recording): Draft => {
  const earlier = recording.kind === 'change' ? recording.earlier : null
  return {
    statement: '',
    decider: UNSAID,
    topic: earlier?.topic ?? null,
    changes: earlier && { decisionId: earlier.id, onlyFor: '' },
    basis: null,
    decidedOn: null,
    reason: '',
    internal: earlier?.internal ?? false,
    teamStatement: '',
  }
}

export function RecordDialog({
  open,
  projectId,
  recording,
  decisions,
  topics,
  readAgain,
  onRecorded,
  onClose,
}: {
  open: boolean
  projectId: string
  recording: Recording
  decisions: readonly DecisionView[]
  topics: readonly string[]
  readAgain: () => Promise<void>
  onRecorded: (decision: DecisionView) => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const people = useIssuePeople(projectId, true)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  /** Made with the window, so a second press of the same sentence records nothing twice. */
  const [newDecisionId] = useState(() => crypto.randomUUID())
  const [first] = useState(() => draftOf(recording))
  const [draft, setDraft] = useState(first)
  const [more, setMore] = useState(first.internal)
  const set = (change: Partial<Draft>): void => setDraft((was) => ({ ...was, ...change }))

  const answers = recording.kind === 'answer'
  const question = answers ? (decisions.find(({ id }) => id === recording.question.id) ?? recording.question) : null
  const isQuestion = draft.decider.kind === 'open'
  const statement = draft.statement.trim()
  const reason = draft.reason.trim() ? { reason: draft.reason.trim() } : {}
  const decided = { ...deciderFields(draft.decider, draft.basis), ...(draft.decidedOn && { decidedOn: draft.decidedOn }) }

  const write = (): Promise<DecisionView> => {
    if (question) return decideQuestion(projectId, question.id, { revision: question.revision, statement, ...decided, ...reason })
    const onlyFor = draft.changes?.onlyFor.trim()
    const topic = draft.topic?.trim()
    const teamStatement = draft.teamStatement.trim()
    return recordDecision(projectId, {
      newDecisionId,
      statement,
      ...(isQuestion ? { open: true } : decided),
      ...(topic && { topic }),
      ...reason,
      ...(!isQuestion && draft.changes && { replaces: [{ decisionId: draft.changes.decisionId, ...(onlyFor && { onlyFor }) }] }),
      ...(draft.internal && { internal: true, ...(teamStatement && { teamStatement }) }),
    })
  }
  const ready = statement !== '' && !deciderMissing(draft.decider)
  const save = async (): Promise<void> => {
    if (!ready || busy) return
    const saved = await run(write)
    if (!saved) return
    onRecorded(saved)
    onClose()
  }

  const about = question ? question.statement : recording.kind === 'change' ? t('record.insteadOf', { statement: recording.earlier.statement }) : null
  return (
    <DecisionWindow
      open={open}
      testId="decision-record"
      title={t('record.title')}
      about={about}
      save={t('record.save')}
      busy={busy}
      refused={refused}
      dirty={JSON.stringify(draft) !== JSON.stringify(first)}
      ready={ready}
      onSave={() => void save()}
      onClose={onClose}
    >
      <SentenceField label={t(isQuestion ? 'record.placeholderOpen' : 'record.placeholder')} value={draft.statement} onChange={(next) => set({ statement: next })} onSubmit={() => void save()} />
      <div className="mt-8 flex flex-col">
        <DeciderRow people={people} names={namesOutside(decisions)} value={draft.decider} onChange={(decider) => set({ decider })} mayStayOpen={recording.kind === 'new'} />
        {!answers && <TopicRow topics={topics} value={draft.topic} onChange={(topic) => set({ topic, ...(recording.kind === 'new' && { changes: null }) })} />}
        {!answers && !isQuestion && (
          <ChangesRow
            candidates={recording.kind === 'change' ? [recording.earlier] : draft.topic === null ? [] : inForce(decisions, draft.topic)}
            value={draft.changes}
            onChange={(changes) => set({ changes })}
          />
        )}
        {more ? (
          <>
            {!isQuestion && draft.decider.kind === 'outside' && <BasisRow value={draft.basis} onChange={(basis) => set({ basis })} />}
            {!isQuestion && <DecidedOnRow value={draft.decidedOn} onChange={(decidedOn) => set({ decidedOn })} />}
            <TextRow label={t('fields.reason')} value={draft.reason} onChange={(next) => set({ reason: next })} maxLength={MAX_DECISION_REASON} testId="decision-reason" />
            {!answers && (
              <FormRow label={t('fields.internal')} htmlFor="decision-internal">
                <Checkbox id="decision-internal" checked={draft.internal} onCheckedChange={(checked) => set({ internal: checked === true })} data-testid="decision-internal" />
              </FormRow>
            )}
            {draft.internal && (
              <TextRow label={t('fields.teamStatement')} value={draft.teamStatement} onChange={(next) => set({ teamStatement: next })} maxLength={MAX_DECISION_STATEMENT} testId="decision-team-statement" />
            )}
          </>
        ) : (
          <div className="border-t pt-1">
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground -ml-3.5" onClick={() => setMore(true)} data-attr="decision-more" data-testid="decision-more">
              {t('record.more')}
            </Button>
          </div>
        )}
      </div>
    </DecisionWindow>
  )
}
