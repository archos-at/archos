import { addCalendarDays, localCalendarDay, officeDay } from '@/lib/format'
import type { DecisionHint, DecisionStanding, DecisionView } from '@/lib/project-decisions/wire'
import { isPast } from './log'

export const FILTER_GROUPS = ['topic', 'standing', 'decider', 'part', 'when'] as const
export type FilterGroup = (typeof FILTER_GROUPS)[number]
/** Words of one group widen what is shown, another group narrows it. */
export type DecisionFilters = Record<FilterGroup, readonly string[]>

export const NO_FILTERS: DecisionFilters = { topic: [], standing: [], decider: [], part: [], when: [] }

export const FILTER_STANDINGS = ['confirmed', 'unconfirmed', 'open', 'replaced'] as const satisfies readonly DecisionStanding[]
const LAST_DAYS: Readonly<Record<string, number>> = { last7: 7, last30: 30 }
export const LAST_SPANS = Object.keys(LAST_DAYS)

export const isFiltering = (filters: DecisionFilters): boolean => FILTER_GROUPS.some((group) => filters[group].length > 0)

export const dayOf = ({ decidedOn, createdAt }: DecisionView): string => decidedOn ?? officeDay(new Date(createdAt))

const byFrequency = (values: readonly (string | null)[]): string[] => {
  const counts = new Map<string, number>()
  for (const value of values) if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b, 'de')).map(([value]) => value)
}
const alphabetical = (values: readonly string[]): string[] => [...values].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))

/** Only words that lead somewhere in this log. */
export function filterChoices(decisions: readonly DecisionView[]): DecisionFilters {
  const standings = new Set(decisions.map(({ standing }) => standing))
  const days = decisions.map(dayOf)
  const today = localCalendarDay()
  return {
    topic: alphabetical(byFrequency(decisions.map(({ topic }) => topic))),
    standing: FILTER_STANDINGS.filter((standing) => standings.has(standing)),
    decider: byFrequency(decisions.map(({ decidedByName }) => decidedByName)),
    part: alphabetical(byFrequency(decisions.map(({ appliesTo }) => appliesTo))),
    when: [
      ...LAST_SPANS.filter((span) => days.some((day) => isWithin(day, span, today))),
      ...[...new Set(days.map((day) => day.slice(0, 4)))].sort().reverse(),
    ],
  }
}

const isWithin = (day: string, span: string, today: string): boolean => {
  const back = LAST_DAYS[span]
  return back === undefined ? day.startsWith(span) : day > addCalendarDays(today, -back)
}

const holdsFor = (decision: DecisionView, part: string): boolean => {
  if (decision.appliesTo !== null) return decision.appliesTo === part
  return !decision.replacedBy.some(({ confirmed, onlyFor }) => confirmed && onlyFor === part)
}

export function matchesFilters(decision: DecisionView, filters: DecisionFilters, today = localCalendarDay()): boolean {
  const any = (group: FilterGroup, fits: (value: string) => boolean): boolean => filters[group].length === 0 || filters[group].some(fits)
  return (
    (!isPast(decision) || filters.standing.length > 0) &&
    any('topic', (topic) => decision.topic === topic) &&
    any('standing', (standing) => decision.standing === standing) &&
    any('decider', (name) => decision.decidedByName === name) &&
    any('part', (part) => holdsFor(decision, part)) &&
    any('when', (span) => isWithin(dayOf(decision), span, today))
  )
}

/** An internal decision tells others only its topic, so it stays in sight wherever it could belong. */
export const mayFitFilters = ({ topic }: DecisionHint, filters: DecisionFilters): boolean =>
  (filters.topic.length === 0 || (topic !== null && filters.topic.includes(topic))) && (filters.standing.length === 0 || filters.standing.includes('confirmed'))
