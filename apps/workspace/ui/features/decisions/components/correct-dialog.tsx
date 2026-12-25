'use client'

import { useState, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { correctDecision, setReplacedDecisions } from '@/lib/project-decisions/client'
import { MAX_DECISION_REASON, MAX_DECISION_STATEMENT, type CorrectDecisionRequest, type DecisionView } from '@/lib/project-decisions/wire'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { useSeenDecision } from '../hooks/use-seen-decision'
import { inForce } from '../lib/log'
import { DecisionWindow } from './decision-window'
import { BasisRow, ChangesRow, DecidedOnRow, PartRow, SentenceField, TextRow, TopicRow } from './form-rows'

const TEXTS = ['statement', 'topic', 'appliesTo', 'reason', 'decidedOn', 'basis', 'teamStatement'] as const

const textOrNothing = (text: string): string | null => text.trim() || null

const changedBy = ({ replaces }: DecisionView): string | null => replaces.find(({ decisionId }) => decisionId !== null)?.decisionId ?? null

const linksOf = ({ replaces }: DecisionView): string => JSON.stringify(replaces.map(({ decisionId, onlyFor }) => [decisionId, onlyFor]))

/** A slip, the topic, or what it changes. Another decision is a new sentence. */
export function CorrectDialog({
  open,
  projectId,
  decision,
  decisions,
  topics,
  parts,
  readAgain,
  onCorrected,
  onClose,
}: {
  open: boolean
  projectId: string
  decision: DecisionView
  decisions: readonly DecisionView[]
  topics: readonly string[]
  parts: readonly string[]
  readAgain: () => Promise<void>
  onCorrected: (decision: DecisionView) => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const { seen, edits, edit, value, see } = useSeenDecision(decision, refused)
  const [relinked, setRelinked] = useState<{ to: string | null; from: string } | null>(null)
  const { may } = seen
  const question = seen.standing === 'open'
  const before = changedBy(seen)
  const changes = relinked?.from === linksOf(seen) ? relinked.to : before
  const statement = value('statement')

  const corrections: Omit<CorrectDecisionRequest, 'revision'> = Object.fromEntries(
    TEXTS.flatMap((field) => {
      if (edits[field] === undefined) return []
      const next = field === 'statement' ? statement.trim() : field === 'decidedOn' || field === 'basis' ? edits[field] : textOrNothing(edits[field] ?? '')
      return next === seen[field] ? [] : [[field, next]]
    })
  )
  const corrected = Object.keys(corrections).length > 0
  const links = changes !== before || (changes !== null && may.replace && corrections.appliesTo !== undefined)
  const others = seen.replaces.flatMap(({ decisionId, onlyFor }) => (decisionId && decisionId !== before ? [{ decisionId, onlyFor }] : []))

  const write = async (): Promise<DecisionView> => {
    const written = corrected ? await correctDecision(projectId, seen.id, { revision: seen.revision, ...corrections }) : seen
    if (!links) return written
    see(written)
    const replaces = [...others, ...(changes ? [{ decisionId: changes }] : [])]
    return setReplacedDecisions(projectId, seen.id, { revision: written.revision, replaces })
  }
  const save = async (): Promise<void> => {
    const saved = await run(write)
    if (!saved) return
    onCorrected(saved)
    onClose()
  }
  const candidates = inForce(decisions, seen.topic).filter(({ id }) => id !== seen.id)
  const named = seen.replaces.flatMap(({ decisionId, statement: words }) =>
    decisionId && words && decisionId === before && !candidates.some(({ id }) => id === decisionId) ? [{ id: decisionId, statement: words }] : []
  )
  return (
    <DecisionWindow
      open={open}
      testId="decision-correct"
      title={t('correct.title')}
      save={t('correct.save')}
      busy={busy}
      refused={refused}
      dirty={corrected || links}
      ready={(corrected || links) && statement.trim() !== ''}
      onSave={() => void save()}
      onClose={onClose}
    >
      {may.correct ? (
        <SentenceField label={t('fields.statement')} value={statement} onChange={(next) => edit({ statement: next })} onSubmit={() => corrected && void save()} testId="decision-statement-edit" />
      ) : (
        <p className="text-2xl leading-8 font-medium break-words">{seen.statement}</p>
      )}
      <div className="mt-8 flex flex-col">
        {may.sort && <TopicRow names={topics} value={value('topic')} onChange={(topic) => edit({ topic })} />}
        {may.replace && !question && <ChangesRow candidates={[...named, ...candidates]} value={changes} onChange={(to) => setRelinked({ to, from: linksOf(seen) })} />}
        {may.correct && <PartRow names={parts} value={value('appliesTo')} onChange={(appliesTo) => edit({ appliesTo })} />}
        {may.correct && !question && <DecidedOnRow value={value('decidedOn')} onChange={(decidedOn) => edit({ decidedOn })} />}
        {may.correct && !question && seen.decidedByUserId === null && <BasisRow value={value('basis')} onChange={(basis) => edit({ basis })} />}
        {may.correct && <TextRow label={t('fields.reason')} value={value('reason') ?? ''} onChange={(reason) => edit({ reason })} maxLength={MAX_DECISION_REASON} testId="decision-reason-edit" />}
        {may.correct && seen.internal && (
          <TextRow label={t('fields.teamStatement')} value={value('teamStatement') ?? ''} onChange={(teamStatement) => edit({ teamStatement })} maxLength={MAX_DECISION_STATEMENT} testId="decision-team-edit" />
        )}
      </div>
    </DecisionWindow>
  )
}
