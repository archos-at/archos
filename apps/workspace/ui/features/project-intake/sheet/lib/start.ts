import { documentValues, readingDocuments } from '../../components/reading/reading-milestones'
import type { Locale } from '@/i18n'
import type { IntakeView, Suggestion } from '@/lib/project-intake/types'
import { displayValue } from '../../lib/display'
import { questionRound } from './question-round'

const SITE_KEYS: readonly string[] = ['site_address', 'municipality', 'federal_state', 'country']
export const SHOWN_CONTRADICTIONS = 3

/** Work can start from here on: files are there, and what was read from them is never a gate. */
export function startsWithAQuestion(view: IntakeView): boolean {
  if (view.mode === 'closing') return false
  const hasDocuments = view.counts.documentsRead + view.counts.unreadDocuments > 0
  return hasDocuments && (view.status === 'waiting' || view.status === 'reading' || view.status === 'ready')
}

export const openQuestionsInSheet = (view: IntakeView): number => (startsWithAQuestion(view) ? 0 : questionRound(view).openIds.length)

export const stillReading = (view: IntakeView): boolean => view.status === 'waiting' || view.status === 'reading'

export function contradictingValues(item: Suggestion, locale: Locale): string[] {
  return [...new Set([item.display, ...item.alternatives.map((alternative) => displayValue(item.key, alternative.value, locale))])]
}

function weight(item: Suggestion): number {
  if (SITE_KEYS.includes(item.baseKey)) return 0
  return item.decisive || item.baseKey === 'building_class' ? 1 : 2
}

export function contradictionsByWeight(view: IntakeView): Suggestion[] {
  const inputs = new Set(view.derivations.flatMap((derivation) => derivation.inputs.map((input) => input.key)))
  const weightOf = (item: Suggestion): number => (inputs.has(item.key) ? Math.min(1, weight(item)) : weight(item))
  return [...view.contradictions].sort((a, b) => weightOf(a) - weightOf(b))
}

/** The few asked at the top; a contradiction without a row of its own in the list is always among them. */
export function askedContradictions(view: IntakeView): Suggestion[] {
  const listed = new Set(view.groups.flatMap((group) => group.items.map((item) => item.key)))
  return contradictionsByWeight(view).filter((item, index) => index < SHOWN_CONTRADICTIONS || !listed.has(item.key))
}

export type StartPlace = { kind: 'known'; name: string } | { kind: 'contested'; names: string[] } | { kind: 'unknown' }

export function startPlace(view: IntakeView, locale: Locale): StartPlace {
  const contested = contradictionsByWeight(view).find((item) => SITE_KEYS.includes(item.baseKey))
  if (contested) return { kind: 'contested', names: contradictingValues(contested, locale) }
  const { municipality, federalState, address } = view.readingProgress.site
  const name = municipality ?? federalState ?? address
  return name ? { kind: 'known', name } : { kind: 'unknown' }
}

export type ClassCertainty = 'confirmed' | 'fromDocuments' | 'unconfirmed'

export interface StartClass {
  values: number[]
  highRise: boolean
  certainty: ClassCertainty
}

export function startClass(view: IntakeView): StartClass | null {
  const known = view.derivations.filter((derivation) => derivation.value !== null || derivation.highRise)
  if (known.length === 0) return null
  const fromDocuments = new Set(documentValues(view).map((item) => item.key))
  const certainty: ClassCertainty = known.every((derivation) => derivation.suggestion?.state === 'confirmed')
    ? 'confirmed'
    : known.some((derivation) => derivation.inputs.some((input) => fromDocuments.has(input.key)))
      ? 'fromDocuments'
      : 'unconfirmed'
  const values = known.flatMap((derivation) => (derivation.value === null || derivation.highRise ? [] : [derivation.value]))
  return { values: [...new Set(values)].sort((a, b) => a - b), highRise: known.some((derivation) => derivation.highRise), certainty }
}

export interface StartDocuments {
  read: number
  total: number
  unreadable: number
  unread: number
}

export function startDocuments(view: IntakeView): StartDocuments {
  const unreadable = view.start?.unreadableDocuments ?? 0
  const { read, total } = readingDocuments(view)
  const all = view.counts.documentsRead + view.counts.unreadDocuments
  return {
    read,
    total: stillReading(view) ? (total ?? all) : all,
    unreadable,
    unread: Math.max(0, view.counts.unreadDocuments - unreadable),
  }
}
