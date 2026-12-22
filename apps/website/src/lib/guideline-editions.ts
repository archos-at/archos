import type { Locale } from '../i18n/paths'
import data from '../data/guideline-editions.json'

export interface Period {
  guideline: string
  edition: string
  validFrom: string
  validTo: string | null
  provision: string | null
  url: string | null
}

export interface Territory {
  slug: string
  name: string
  bindings: Period[]
  deviations: Period[]
}

export const CHECKED_ON = data.checkedOn
export const TERRITORIES: readonly Territory[] = data.territories
export const GUIDELINES: readonly { key: string; title: string }[] = data.guidelines
export const ENERGY_GUIDELINE = 'oib-rl-6'
export const FAMILY_GUIDELINE = 'oib-rl-2'

const holdsOn = (period: Pick<Period, 'validFrom' | 'validTo'>, date: string) =>
  period.validFrom <= date && (period.validTo === null || date < period.validTo)

export const guidelineNumber = (key: string) => key.replace('oib-rl-', '').replace('-', '.')

export function numbersText(keys: readonly string[], to: string): string {
  const numbers = keys.map(guidelineNumber)
  const whole = numbers.filter((number) => !number.includes('.'))
  const complete = GUIDELINES.map((guideline) => guidelineNumber(guideline.key)).filter(
    (number) => Number(number) >= Number(whole[0]) && Number.parseInt(number) <= Number(whole.at(-1)),
  )
  const unbroken = whole.length > 1 && complete.length === numbers.length
  return unbroken ? `${whole[0]} ${to} ${whole.at(-1)}` : numbers.join(', ')
}

export interface EditionGroup {
  edition: string
  guidelines: string[]
  since: string
  provision: string | null
  url: string | null
}

export function mergedPeriods(territory: Territory, guideline: string): Period[] {
  const merged: Period[] = []
  for (const period of territory.bindings.filter((binding) => binding.guideline === guideline)) {
    const last = merged.at(-1)
    if (last && last.edition === period.edition && last.validTo === period.validFrom) {
      merged[merged.length - 1] = { ...period, validFrom: last.validFrom }
    } else merged.push(period)
  }
  return merged
}

export function editionGroups(territory: Territory, date: string): EditionGroup[] {
  const groups = new Map<string, EditionGroup>()
  for (const { key } of GUIDELINES) {
    const period = mergedPeriods(territory, key).find((candidate) => holdsOn(candidate, date))
    if (!period) continue
    const group = groups.get(period.edition)
    if (group) group.guidelines.push(key)
    else {
      const { edition, validFrom: since, provision, url } = period
      groups.set(edition, { edition, guidelines: [key], since, provision, url })
    }
  }
  return [...groups.values()]
}

export interface Span {
  from: string
  to: string | null
  groups: EditionGroup[]
}

export function spansOf(territory: Territory): Span[] {
  const periods = GUIDELINES.flatMap(({ key }) => mergedPeriods(territory, key))
  const starts = [...new Set(periods.map((period) => period.validFrom))].sort()
  return starts.map((from, i) => ({ from, to: starts[i + 1] ?? null, groups: editionGroups(territory, from) }))
}

export function deviationsOn(territory: Territory, date: string): Period[] {
  return territory.deviations.filter((deviation) => holdsOn(deviation, date))
}

export interface EditionHolders {
  edition: string
  territories: Territory[]
}

export function holdersOf(guideline: string, date: string = CHECKED_ON): EditionHolders[] {
  const holders = new Map<string, Territory[]>()
  for (const territory of TERRITORIES) {
    const period = mergedPeriods(territory, guideline).find((candidate) => holdsOn(candidate, date))
    if (period) holders.set(period.edition, [...(holders.get(period.edition) ?? []), territory])
  }
  return [...holders].map(([edition, territories]) => ({ edition, territories })).sort((a, b) => b.edition.localeCompare(a.edition))
}

const LANGUAGE: Record<Locale, string> = { de: 'de-AT', en: 'en-GB' }
const UTC = { timeZone: 'UTC' } as const

export const editionText = (edition: string, locale: Locale) =>
  new Intl.DateTimeFormat(LANGUAGE[locale], { month: 'long', year: 'numeric', ...UTC }).format(new Date(`${edition}-01`))

export const dateText = (date: string, locale: Locale) =>
  new Intl.DateTimeFormat(LANGUAGE[locale], { day: 'numeric', month: 'long', year: 'numeric', ...UTC }).format(new Date(date))

export const listText = (items: readonly string[], locale: Locale) =>
  new Intl.ListFormat(LANGUAGE[locale], { type: 'conjunction' }).format(items)
