'use client'

import { useState, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { correctDecision, setReplacedDecisions } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/view'
import { MAX_DECISION_REASON, type CorrectDecisionRequest } from '@/lib/project-decisions/wire'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { useSeenDecision } from '../hooks/use-seen-decision'
import { isFolderChoice } from '../lib/folders'
import { coversAll, inForce } from '../lib/log'
import { useDecisionWords } from '../lib/use-decision-words'
import { DecisionWindow } from './decision-window'
import { ChangesRow, DecidedOnRow, PartRow, SentenceField, TextRow, FolderChoiceRow } from './form-rows'

const TEXTS = ['statement', 'folder', 'appliesTo', 'reason', 'decidedOn'] as const

const textOrNothing = (text: string): string | null => text.trim() || null

const changedBy = ({ replaces }: DecisionView): string | null => replaces.find(({ decisionId }) => decisionId !== null)?.decisionId ?? null

const linksOf = ({ replaces }: DecisionView): string => JSON.stringify(replaces.map(({ decisionId }) => decisionId))

/** A slip, the folder, or what it changes. Another decision is a new sentence. */
export function CorrectDialog({
  open,
  projectId,
  decision,
  decisions,
  folders,
  parts,
  readAgain,
  onCorrected,
  onClose,
}: {
  open: boolean
  projectId: string
  decision: DecisionView
  decisions: readonly DecisionView[]
  folders: readonly string[]
  parts: readonly string[]
  readAgain: () => Promise<void>
  onCorrected: (decision: DecisionView) => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { readBy } = useDecisionWords()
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
      const next = field === 'statement' ? statement.trim() : field === 'decidedOn' ? edits[field] : textOrNothing(edits[field] ?? '')
      return next === seen[field] ? [] : [[field, next]]
    })
  )
  const corrected = Object.keys(corrections).length > 0
  const links = changes !== before
  const earlier = decisions.find(({ id }) => id === before)
  /** It gives up the earlier one before it holds for less than that one does. */
  const outgrown = earlier !== undefined && corrections.appliesTo !== undefined && !coversAll({ appliesTo: corrections.appliesTo }, earlier)
  const others = seen.replaces.flatMap(({ decisionId }) => (decisionId && decisionId !== before ? [decisionId] : []))

  const write = async (): Promise<DecisionView> => {
    const reword = ({ revision }: DecisionView): Promise<DecisionView> => correctDecision(projectId, seen.id, { revision, ...corrections })
    const relink = ({ revision }: DecisionView): Promise<DecisionView> => setReplacedDecisions(projectId, seen.id, { revision, replaces: [...others, ...(changes ? [changes] : [])] })
    if (!corrected || !links) return corrected ? reword(seen) : relink(seen)
    const [first, second] = outgrown ? [relink, reword] : [reword, relink]
    const written = await first(seen)
    see(written)
    return second(written)
  }
  const save = async (): Promise<void> => {
    const saved = await run(write)
    if (!saved) return
    onCorrected(saved)
    onClose()
  }
  const candidates = inForce(decisions, seen.folder).filter(({ id }) => id !== seen.id)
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
      ready={(corrected || links) && statement.trim() !== '' && isFolderChoice(value('folder'))}
      onSave={() => void save()}
      onClose={onClose}
    >
      {may.correct ? (
        <SentenceField label={t('fields.statement')} value={statement} onChange={(next) => edit({ statement: next })} onSubmit={() => corrected && void save()} testId="decision-statement-edit" />
      ) : (
        <p className="text-2xl leading-8 font-medium break-words">{seen.statement}</p>
      )}
      <div className="mt-8 flex flex-col">
        {may.sort && <FolderChoiceRow names={folders} value={value('folder')} onChange={(folder) => edit({ folder })} />}
        {may.replace && !question && <ChangesRow label={t('fields.changes')} none={t('fields.changesNothing')} candidates={[...named, ...candidates]} value={changes} onChange={(to) => setRelinked({ to, from: linksOf(seen) })} />}
        {may.correct && <PartRow names={parts} value={value('appliesTo')} onChange={(appliesTo) => edit({ appliesTo })} />}
        {may.correct && !question && <DecidedOnRow value={value('decidedOn')} onChange={(decidedOn) => edit({ decidedOn })} />}
        {may.correct && <TextRow label={t('fields.reason')} value={value('reason') ?? ''} onChange={(reason) => edit({ reason })} maxLength={MAX_DECISION_REASON} testId="decision-reason-edit" />}
        {seen.internal && <p className="text-muted-foreground border-t pt-4 text-sm">{readBy(seen).join(' ')}</p>}
      </div>
    </DecisionWindow>
  )
}
