import { numberRegions, type CompareAlignment, type CompareRegion, type NumberedRegion } from '@/lib/documents/revision-compare-types'
import { readsOn, type AnswerMessage, type PlanRevision } from './answer-places'
import { revisionCompareCardSchema } from './generated'
import type { AnswerCard } from './schemas'

type RevisionCompareData = Extract<AnswerCard, { type: 'revision_compare' }>

/** A comparison an answer made, as the plan of its newer revision draws it. */
export interface ComparedOnPlan {
  key: string
  older: { id: string; name: string | null }
  newerId: string
  page: number
  changes: NumberedRegion[]
  alignment: CompareAlignment | null
}

export const comparisonKey = (olderId: string, newerId: string, page: number): string => `${olderId}:${newerId}:${page}`

export const comparedRegions = (changes: RevisionCompareData['changes'], page: number): CompareRegion[] =>
  (changes ?? []).map(({ region: [x, y, w, h], label, triage }) => ({ page, x, y, w, h, label, ...(triage ? { triage } : {}) }))

function comparisonsOf(message: AnswerMessage, documentId: string, revision: PlanRevision | null): ComparedOnPlan[] {
  if (message.role !== 'assistant' || !readsOn(null, new Date(message.timestamp), revision)) return []
  return (message.cards ?? []).flatMap((raw) => {
    if (typeof raw !== 'object' || raw === null || (raw as { type?: unknown }).type !== 'revision_compare') return []
    const parsed = revisionCompareCardSchema.safeParse(raw)
    if (!parsed.success || parsed.data.newer_id !== documentId) return []
    const { older_id, newer_id, older_name, page, changes, alignment } = parsed.data
    const numbered = numberRegions(comparedRegions(changes, page))
    if (numbered.length === 0) return []
    return [
      {
        key: comparisonKey(older_id, newer_id, page),
        older: { id: older_id, name: older_name ?? null },
        newerId: newer_id,
        page,
        changes: numbered,
        alignment: (alignment as CompareAlignment | null | undefined) ?? null,
      },
    ]
  })
}

/** The comparison the plan shows: the one picked in the chat, otherwise the newest answer's own. */
export function comparedOnPlan(
  messages: readonly AnswerMessage[],
  documentId: string,
  picked: string | null,
  revision: PlanRevision | null = null,
): ComparedOnPlan | null {
  const chosen = picked
    ? messages.flatMap((message) => comparisonsOf(message, documentId, revision)).findLast(({ key }) => key === picked)
    : undefined
  if (chosen) return chosen
  const newest = messages.findLast((message) => message.role === 'assistant')
  return (newest && comparisonsOf(newest, documentId, revision)[0]) ?? null
}
