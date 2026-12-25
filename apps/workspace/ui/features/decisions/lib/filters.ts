import { addCalendarDays, localCalendarDay, officeDay } from '@/lib/format'
import type { DecisionView } from '@/lib/project-decisions/view'
import type { DecisionStanding } from '@/lib/project-decisions/wire'

export const FILTER_GROUPS = ['folder', 'standing', 'decider', 'part', 'when'] as const
export type FilterGroup = (typeof FILTER_GROUPS)[number]
/** Words of one group widen what is shown, another group narrows it. */
export type DecisionFilters = Record<FilterGroup, readonly string[]>

export const NO_FILTERS: DecisionFilters = { folder: [], standing: [], decider: [], part: [], when: [] }

export const FILTER_STANDINGS = ['confirmed', 'unconfirmed', 'open', 'replaced'] as const satisfies readonly DecisionStanding[]
const LAST_DAYS: Readonly<Record<string, number>> = { last7: 7, last30: 30 }
const filedUnder = ({ standing }: DecisionView): DecisionStanding => (standing === 'outdated' ? 'replaced' : standing)
export const LAST_SPANS = Object.keys(LAST_DAYS)

export const isFiltering = (filters: DecisionFilters): boolean => FILTER_GROUPS.some((group) => filters[group].length > 0)

export const dayOf = ({ decidedOn, createdAt }: DecisionView): string => decidedOn ?? officeDay(new Date(createdAt))

const byFrequency = (values: readonly (string | null)[]): string[] => {
  const counts = new Map<string, number>()
  for (const value of values) if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b, 'de')).map(([value]) => value)
}
const alphabetical = (values: readonly string[]): string[] => [...values].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }))

const LEAST_TYPED = 3

/** The part somebody searches for by its name. */
export function partSearched(query: string, parts: readonly string[]): string | null {
  const typed = query.trim().toLocaleLowerCase('de')
  if (typed.length < LEAST_TYPED) return null
  return parts.map((part) => [part, part.toLocaleLowerCase('de')] as const).find(([, name]) => name.startsWith(typed) || ` ${typed} `.includes(` ${name} `))?.[0] ?? null
}

/** Only words that lead somewhere in this log. */
export function filterChoices(decisions: readonly DecisionView[]): DecisionFilters {
  const standings = new Set(decisions.map(filedUnder))
  const days = decisions.map(dayOf)
  const today = localCalendarDay()
  return {
    folder: alphabetical(byFrequency(decisions.map(({ folder }) => folder))),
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

export function matchesFilters(decision: DecisionView, filters: DecisionFilters, today = localCalendarDay()): boolean {
  const any = (group: FilterGroup, fits: (value: string) => boolean): boolean => filters[group].length === 0 || filters[group].some(fits)
  return (
    any('folder', (folder) => decision.folder === folder) &&
    any('standing', (standing) => filedUnder(decision) === standing) &&
    any('decider', (name) => decision.decidedByName === name) &&
    any('part', (part) => decision.appliesTo === null || decision.appliesTo === part) &&
    any('when', (span) => isWithin(dayOf(decision), span, today))
  )
}
