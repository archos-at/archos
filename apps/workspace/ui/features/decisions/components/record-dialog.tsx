'use client'

import { useState, type JSX } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useIssuePeople } from '@/components/project-issue/issue-fields'
import { Checkbox } from '@/components/ui/checkbox'
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { decideQuestion, recordDecision } from '@/lib/project-decisions/client'
import { DECISION_REFUSAL, MAX_DECISION_REASON, MAX_DECISION_STATEMENT, type DecisionBasis, type DecisionView } from '@/lib/project-decisions/wire'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { deciderFields, deciderMissing, UNSAID, type Decider } from '../lib/decider'
import { inForce, namesOutside } from '../lib/log'
import { AttachDialog, DocumentGlyph, type Attachable } from './attach-dialog'
import { DecisionWindow } from './decision-window'
import { BasisRow, ChangesRow, DecidedOnRow, DeciderRow, FormRow, PartRow, SentenceField, TextRow, TopicRow } from './form-rows'

/** Something new, the answer to an open question, or the sentence that takes an earlier one's place. */
export type Recording = { kind: 'new'; topic: string | null } | { kind: 'answer'; question: DecisionView } | { kind: 'change'; earlier: DecisionView }

interface Draft {
  statement: string
  decider: Decider
  topic: string | null
  appliesTo: string | null
  changes: string | null
  basis: DecisionBasis | null
  decidedOn: string | null
  reason: string
  internal: boolean
  teamStatement: string
  attached: readonly Attachable[]
}

const draftOf = (recording: Recording): Draft => {
  const earlier = recording.kind === 'change' ? recording.earlier : null
  return {
    statement: '',
    decider: UNSAID,
    topic: recording.kind === 'new' ? recording.topic : (earlier?.topic ?? null),
    appliesTo: earlier?.appliesTo ?? null,
    changes: earlier?.id ?? null,
    basis: null,
    decidedOn: null,
    reason: '',
    internal: earlier?.internal ?? false,
    teamStatement: '',
    attached: [],
  }
}

export function RecordDialog({
  open,
  projectId,
  collectionName,
  recording,
  decisions,
  topics,
  parts,
  leads,
  readAgain,
  onRecorded,
  onClose,
}: {
  open: boolean
  projectId: string
  collectionName: string | undefined
  recording: Recording
  decisions: readonly DecisionView[]
  topics: readonly string[]
  parts: readonly string[]
  leads: boolean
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
  const [attaching, setAttaching] = useState(false)
  const [readersAsked, setReadersAsked] = useState(false)
  if (refused === DECISION_REFUSAL.sayWhoReads && !readersAsked) {
    setReadersAsked(true)
    setMore(true)
  }
  const set = (change: Partial<Draft>): void => setDraft((was) => ({ ...was, ...change }))

  const answers = recording.kind === 'answer'
  const [read, setRead] = useState(answers ? recording.question : null)
  const now = read && decisions.find(({ id }) => id === read.id)
  if (read && now && refused !== null && now.revision > read.revision) setRead(now)
  const question = read
  const isQuestion = draft.decider.kind === 'open'
  const statement = draft.statement.trim()
  const reason = draft.reason.trim() ? { reason: draft.reason.trim() } : {}
  const decided = { ...deciderFields(draft.decider, draft.basis), ...(draft.decidedOn && { decidedOn: draft.decidedOn }) }

  const write = (): Promise<DecisionView> => {
    if (question) return decideQuestion(projectId, question.id, { revision: question.revision, statement, ...decided, ...reason })
    const appliesTo = draft.appliesTo?.trim()
    const topic = draft.topic?.trim()
    const teamStatement = draft.teamStatement.trim()
    return recordDecision(projectId, {
      newDecisionId,
      statement,
      ...(isQuestion ? { open: true } : decided),
      ...(topic && { topic }),
      ...(appliesTo && { appliesTo }),
      ...reason,
      ...(!isQuestion && draft.changes && { replaces: [{ decisionId: draft.changes }] }),
      ...((draft.internal || readersAsked) && { internal: draft.internal }),
      ...(draft.internal && teamStatement && { teamStatement }),
      ...(draft.attached.length > 0 && { documentIds: draft.attached.map(({ id }) => id) }),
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

  const willHold = (): string => {
    const { decider } = draft
    if (isQuestion) return t('record.staysOpen')
    if (decider.kind === 'member' && !decider.you) return t('record.holdsOnceYes', { name: decider.name })
    return decider.kind === 'member' || leads ? t('record.holdsNow') : t('record.holdsOnceLead')
  }
  const decidedOnRow = <DecidedOnRow value={draft.decidedOn} onChange={(decidedOn) => set({ decidedOn })} />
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
        {draft.decider.kind === 'outside' && (
          <>
            <BasisRow value={draft.basis} onChange={(basis) => set({ basis })} />
            {decidedOnRow}
          </>
        )}
        {!answers && <TopicRow names={topics} value={draft.topic} onChange={(topic) => set({ topic, ...(recording.kind === 'new' && { changes: null }) })} />}
        {!answers && !isQuestion && (
          <ChangesRow
            candidates={recording.kind === 'change' ? [recording.earlier] : draft.topic === null ? [] : inForce(decisions, draft.topic)}
            value={draft.changes}
            onChange={(changes) => set({ changes })}
          />
        )}
        {!answers && (more || parts.length > 0 || draft.changes !== null) && <PartRow names={parts} value={draft.appliesTo} onChange={(appliesTo) => set({ appliesTo })} />}
        {more ? (
          <>
            {!isQuestion && draft.decider.kind !== 'outside' && decidedOnRow}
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
        ) : null}
        {draft.attached.map((document) => (
          <div key={document.id} className="flex min-h-12 items-center gap-2 border-t" data-testid="decision-record-attached">
            <DocumentGlyph isPage={document.isPage} />
            <span className="min-w-0 flex-1 truncate text-sm pointer-coarse:text-base">{document.name}</span>
            <Button type="button" variant="ghost" size="icon" className="-mr-2.5" aria-label={t('menu.takeOff', { name: document.name })} onClick={() => set({ attached: draft.attached.filter(({ id }) => id !== document.id) })} data-attr="decision-record-take-off">
              <X aria-hidden />
            </Button>
          </div>
        ))}
        <div className="flex items-center gap-1 border-t pt-1">
          {!more && (
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground -ml-3.5" onClick={() => setMore(true)} data-attr="decision-more" data-testid="decision-more">
              {t('record.more')}
            </Button>
          )}
          {!answers && (
            <Button type="button" variant="ghost" size="sm" className={more ? 'text-muted-foreground -ml-3.5' : 'text-muted-foreground'} onClick={() => setAttaching(true)} data-attr="decision-record-attach" data-testid="decision-record-attach">
              {t('record.attach')}
            </Button>
          )}
        </div>
        <p className="text-muted-foreground pt-4 text-sm" data-testid="decision-will-hold">
          {willHold()}
        </p>
      </div>
      <WhileOpen value={attaching || null}>
        {(_, showing) => (
          <AttachDialog
            open={showing}
            projectId={projectId}
            collectionName={collectionName}
            holding={new Set(draft.attached.map(({ id }) => id))}
            onPick={(picked) => {
              set({ attached: [...draft.attached, ...picked] })
              setAttaching(false)
            }}
            onClose={() => setAttaching(false)}
          />
        )}
      </WhileOpen>
    </DecisionWindow>
  )
}
