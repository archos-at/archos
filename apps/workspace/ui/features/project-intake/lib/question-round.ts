import type { DocumentRequest, IntakeView, Need, Suggestion } from '@/lib/project-intake/types'
import { classifyingContradictions } from './contradictions'

export const ROUND_GROUPS = ['contradiction', 'missing', 'voluntary'] as const
export type RoundGroup = (typeof ROUND_GROUPS)[number]
export const MAX_DOCUMENTS_ASKED = 3

export type RoundEntry =
  | { id: string; group: 'missing'; kind: 'need'; need: Need }
  | { id: string; group: 'contradiction'; kind: 'contradiction'; contradiction: Suggestion }
  | { id: string; group: 'voluntary'; kind: 'documents'; requests: DocumentRequest[] }

export interface QuestionRound {
  questions: Need[]
  requests: DocumentRequest[]
  contradictions: Suggestion[]
  entries: RoundEntry[]
  /** What still changes the classification; the voluntary documents are never counted as open. */
  openIds: string[]
  more: Need[]
}

/** Everything not known yet, each once, those that decide something first. */
export function openGaps(view: IntakeView): Need[] {
  const round = questionRound(view)
  return [...round.questions, ...round.more]
}

export function questionRound(view: IntakeView): QuestionRound {
  const register = view.locationRegister
  const known = new Map<string, Need>()
  const unsettled = (register?.documentRequests ?? []).filter((request) => !request.satisfied)
  const named = [
    ...(register?.questions ?? []),
    ...view.questions,
    ...unsettled.flatMap((request) => request.needs),
    ...view.openQuestions,
  ]
  for (const need of named) if (need.state === 'open' && !known.has(need.key)) known.set(need.key, need)
  const contradictions = classifyingContradictions(view)
  const contested = new Set(view.contradictions.map((item) => item.key))
  const gaps = [...known.values()].filter((need) => !contested.has(need.key))
  // Without the place no law applies, so what places the project is asked like what decides its class.
  const placing = new Set((register?.questions ?? []).map((need) => need.key))
  const asked = (need: Need): boolean => need.decisive || placing.has(need.key)
  const questions = gaps.filter(asked)
  const requests = unsettled.slice(0, MAX_DOCUMENTS_ASKED)
  const deciding: RoundEntry[] = [
    ...contradictions.map(
      (contradiction): RoundEntry => ({
        id: `contradiction:${contradiction.key}`,
        group: 'contradiction',
        kind: 'contradiction',
        contradiction,
      })
    ),
    ...questions.map((need): RoundEntry => ({ id: `question:${need.key}`, group: 'missing', kind: 'need', need })),
  ]
  return {
    questions,
    requests,
    contradictions,
    entries: requests.length > 0 ? [...deciding, { id: 'documents', group: 'voluntary', kind: 'documents', requests }] : deciding,
    openIds: deciding.map((entry) => entry.id),
    more: gaps.filter((need) => !asked(need)),
  }
}
