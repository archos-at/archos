import type { Locale, Translator } from '@/i18n'
import type { ProjectPrimitiveValue } from '@/lib/project-profile/types'
import { baseKeyOf, displayValue, questionForKey } from '../../lib/display'
import type { SectionFacts } from './building-section'
import type { DerivationReview, IntakeDecision, IntakeView, Suggestion, SuggestionGroup } from '@/lib/project-intake/types'

export const TOP_FINDINGS = 8

export function findings(groups: readonly SuggestionGroup[]): Suggestion[] {
  return groups.flatMap((group) => group.items).filter((item) => item.state !== 'contested')
}

function classInputKeys(derivations: readonly DerivationReview[]): Set<string> {
  return new Set(derivations.flatMap((derivation) => derivation.inputs.map((input) => input.key)))
}

function rank(item: Suggestion, inputs: Set<string>): number {
  if (item.decisive && item.state === 'suggested') return 0
  if (inputs.has(item.key)) return 1
  if (item.evidence.some((entry) => entry.kind === 'document')) return 2
  return 3
}

export function topFindings(
  groups: readonly SuggestionGroup[],
  derivations: readonly DerivationReview[],
  limit: number = TOP_FINDINGS
): Suggestion[] {
  const inputs = classInputKeys(derivations)
  return findings(groups)
    .map((item, index) => ({ item, index, rank: rank(item, inputs) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .slice(0, limit)
    .map(({ item }) => item)
}

export function restByTopic(groups: readonly SuggestionGroup[], shown: readonly Suggestion[]): SuggestionGroup[] {
  const apart = new Set(shown.map((item) => item.key))
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.state !== 'contested' && !apart.has(item.key)),
    }))
    .filter((group) => group.items.length > 0)
}

export function finishDecisions(view: Pick<IntakeView, 'groups' | 'derivations'>): IntakeDecision[] {
  const classes = view.derivations.flatMap(({ suggestion }): IntakeDecision[] =>
    suggestion?.state === 'suggested' ? [{ key: suggestion.key, action: 'confirm' }] : []
  )
  return [...takeAllDecisions(view.groups), ...classes]
}

export function takeAllDecisions(groups: readonly SuggestionGroup[]): IntakeDecision[] {
  return findings(groups)
    .filter((item) => item.state === 'suggested')
    .map((item): IntakeDecision => ({ key: item.key, action: 'confirm' }))
}

export function wasEntered(item: Pick<Suggestion, 'evidence'>): boolean {
  return item.evidence.length > 0 && item.evidence.every((entry) => entry.kind === 'person')
}

export function shortLabel(label: string): string {
  const short = label.replace(/\s*\([^()]*\)\s*$/u, '').trim()
  return short.length > 0 ? short : label
}

export function documentName(fileName: string): string {
  const trimmed = fileName.trim()
  const dot = trimmed.lastIndexOf('.')
  return dot > 0 && trimmed.length - dot <= 5 ? trimmed.slice(0, dot) : trimmed
}

export function leadDerivation(derivations: readonly DerivationReview[]): DerivationReview | null {
  return (
    derivations.find((derivation) => derivation.suggestion?.state === 'suggested') ??
    derivations.find((derivation) => derivation.value !== null || derivation.highRise) ??
    derivations[0] ??
    null
  )
}

export const REASON_INPUTS = [
  'escape_level_m',
  'storeys_above_ground',
  'use_units',
  'units_over_400',
  'gfa_above_ground',
] as const
export type ReasonInput = (typeof REASON_INPUTS)[number]

export const REASON_INPUT_IDS = {
  escape_level_m: 'escapeLevel',
  storeys_above_ground: 'storeysAboveGround',
  use_units: 'units',
  units_over_400: 'unitOver400',
  gfa_above_ground: 'grossFloorArea',
} as const satisfies Record<ReasonInput, string>

export const CLASS_INPUT_IDS: Record<string, string> = {
  building_type: 'buildingType',
  building_position: 'buildingPosition',
  access_three_sides: 'accessThreeSides',
  storeys_above_ground: 'storeysAboveGround',
  escape_level_m: 'escapeLevel',
  gfa_above_ground: 'grossFloorArea',
  use_units: 'units',
  units_over_400: 'unitOver400',
  uses: 'uses',
}

export function yesNo(value: ProjectPrimitiveValue): boolean | null {
  if (typeof value === 'boolean') return value
  if (value === 'yes') return true
  if (value === 'no') return false
  return null
}

export function classInputValue(t: Translator, locale: Locale, key: string, value: ProjectPrimitiveValue): string {
  const id = CLASS_INPUT_IDS[baseKeyOf(key)]
  const question = questionForKey(key, locale)
  if (!id || !question) return displayValue(key, value, locale)
  const token = (raw: string): string => t(`class.value.${id}.${raw}`)
  const answer = question.type === 'boolean' ? yesNo(value) : null
  if (answer !== null) return t(answer ? 'class.value.yes' : 'class.value.no')
  if (Array.isArray(value) && value.length > 0 && question.options) return value.map((item) => token(String(item))).join(', ')
  if (typeof value === 'string' && question.options) return token(value)
  if (typeof value === 'number') {
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value)
    return question.unit ? `${number} ${question.unit}` : number
  }
  return displayValue(key, value, locale)
}

export function classOpen(derivation: DerivationReview): boolean {
  return derivation.value === null && !derivation.highRise
}

export function inputOf(derivation: DerivationReview, base: string): ProjectPrimitiveValue {
  return derivation.inputs.find((input) => baseKeyOf(input.key) === base)?.value ?? null
}

export function sectionFacts(derivation: DerivationReview, t: Translator, locale: Locale): SectionFacts | null {
  const storeys = inputOf(derivation, 'storeys_above_ground')
  if (typeof storeys !== 'number') return null
  const escape = inputOf(derivation, 'escape_level_m')
  const position = inputOf(derivation, 'building_position')
  const level = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return {
    storeys,
    escapeLevel: typeof escape === 'number' ? escape : null,
    escapeText: typeof escape === 'number' ? classInputValue(t, locale, 'escape_level_m', escape) : null,
    levelText: typeof escape === 'number' ? `+${level.format(escape)}` : null,
    groundText: `±${level.format(0)}`,
    neighbours: position === 'terraced' ? 2 : position === 'attached' ? 1 : 0,
  }
}

export function reasonInputs(
  derivation: DerivationReview,
  limit = 3
): Array<{ base: ReasonInput; key: string; value: DerivationReview['inputs'][number]['value'] }> {
  const byBase = new Map(derivation.inputs.map((input) => [input.key.split('@')[0], input]))
  return REASON_INPUTS.flatMap((base) => {
    const input = byBase.get(base)
    return input ? [{ base, key: input.key, value: input.value }] : []
  }).slice(0, limit)
}

export function confirmedCount(view: Pick<IntakeView, 'groups' | 'derivations'>): number {
  const values = view.groups.flatMap((group) => group.items).filter((item) => item.state === 'confirmed').length
  const classes = view.derivations.filter((derivation) => derivation.suggestion?.state === 'confirmed').length
  return values + classes
}
