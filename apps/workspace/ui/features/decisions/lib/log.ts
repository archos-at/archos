import type { DecisionHint, DecisionView, LinkedDecision } from '@/lib/project-decisions/wire'
import { matchesEveryWord } from '@/shared/utils/every-word'

export interface LogEntry {
  decision: DecisionView
  under: DecisionView[]
}

export interface LogTopic {
  topic: string | null
  entries: LogEntry[]
  hints: DecisionHint[]
}

const READING_ORDER: Record<DecisionView['standing'], number> = { confirmed: 0, unconfirmed: 1, open: 2, replaced: 3, not_decided: 4 }

const inReadingOrder = (a: DecisionView, b: DecisionView): number => READING_ORDER[a.standing] - READING_ORDER[b.standing] || a.number - b.number

const isPast = ({ standing }: DecisionView): boolean => standing === 'replaced' || standing === 'not_decided'

export const waitingForReader = (decisions: readonly DecisionView[]): DecisionView[] =>
  decisions.filter((decision) => decision.waitsForMe).sort((a, b) => Number(b.replaces.length > 0) - Number(a.replaces.length > 0) || a.number - b.number)

export const inForce = (decisions: readonly DecisionView[], topic: string | null): DecisionView[] =>
  decisions.filter((decision) => decision.standing === 'confirmed' && decision.topic === topic).sort(inReadingOrder)

export const namesOutside = (decisions: readonly DecisionView[]): string[] => [
  ...new Set(decisions.flatMap(({ decidedByUserId, decidedByName }) => (decidedByUserId === null && decidedByName !== null ? [decidedByName] : []))),
]

const isFound = (decision: DecisionView, query: string): boolean =>
  matchesEveryWord([decision.statement, decision.question, decision.reason, decision.topic, decision.decidedByName, decision.askedName, decision.createdByName], query)

const byName = (a: LogTopic, b: LogTopic): number => {
  if (a.topic === null || b.topic === null) return a.topic === b.topic ? 0 : a.topic === null ? -1 : 1
  return a.topic.localeCompare(b.topic, 'de')
}

export const successors = ({ replacedBy }: Pick<DecisionView, 'replacedBy'>): LinkedDecision[] => replacedBy.filter(({ confirmed, onlyFor }) => confirmed && onlyFor === null)

/** Reads the log by what holds now: a past sentence is followed to the one that took its place. */
function whatHolds(decisions: readonly DecisionView[]): (decisionId: string | null) => DecisionView | null {
  const byId = new Map(decisions.map((decision) => [decision.id, decision]))
  return (decisionId) => {
    const seen = new Set<string>()
    for (let at = byId.get(decisionId ?? ''); at && !seen.has(at.id); at = byId.get(successors(at)[0]?.decisionId ?? '')) {
      if (at.standing === 'confirmed') return at
      seen.add(at.id)
    }
    return null
  }
}

/** The sentence each one belongs under: the one in force that it changes, followed up to one that changes nothing itself. */
function sentenceAbove(decision: DecisionView, holding: (decisionId: string | null) => DecisionView | null): DecisionView | null {
  const seen = new Set([decision.id])
  let above: DecisionView | null = null
  for (let at: DecisionView | undefined = decision; at; ) {
    const next: DecisionView | undefined = at.replaces.flatMap(({ decisionId }) => holding(decisionId) ?? []).find(({ id }) => !seen.has(id))
    if (next) seen.add((above = next).id)
    at = next
  }
  return above
}

/** What is read: everything that stands, and what is past only where it was searched for or opened. */
export function logTopics(
  { decisions, hints }: { decisions: readonly DecisionView[]; hints: readonly DecisionHint[] },
  { query, openedId }: { query: string; openedId: string | null }
): LogTopic[] {
  const searching = query.trim() !== ''
  const readable = decisions.filter((decision) => !isPast(decision) || searching || decision.id === openedId)
  const holding = whatHolds(decisions)
  const entries = new Map<string, LogEntry>()
  const entryOf = (decision: DecisionView): LogEntry => {
    const entry = entries.get(decision.id) ?? { decision, under: [] }
    entries.set(decision.id, entry)
    return entry
  }
  for (const decision of readable) {
    const above = isPast(decision) ? null : sentenceAbove(decision, holding)
    if (above) entryOf(above).under.push(decision)
    else entryOf(decision)
  }
  const topics = new Map<string | null, LogTopic>()
  const topicOf = (topic: string | null): LogTopic => {
    const known = topics.get(topic) ?? { topic, entries: [], hints: [] }
    topics.set(topic, known)
    return known
  }
  for (const entry of entries.values()) {
    const group = [entry.decision, ...entry.under]
    if (searching && !group.some((decision) => isFound(decision, query)) && !group.some(({ id }) => id === openedId)) continue
    entry.under.sort(inReadingOrder)
    topicOf(entry.decision.topic).entries.push(entry)
  }
  for (const hint of hints) {
    if (!searching || matchesEveryWord([hint.teamStatement, hint.topic, hint.askName], query)) topicOf(hint.topic).hints.push(hint)
  }
  for (const topic of topics.values()) topic.entries.sort((a, b) => inReadingOrder(a.decision, b.decision))
  return [...topics.values()].sort(byName)
}

export const countRead = (topics: readonly LogTopic[]): number =>
  topics.reduce((sum, { entries, hints }) => sum + hints.length + entries.reduce((all, { under }) => all + 1 + under.length, 0), 0)
