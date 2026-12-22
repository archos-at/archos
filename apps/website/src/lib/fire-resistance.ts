import type { RequirementColumn } from './building-class'

export const NON_COMBUSTIBLE = '+A2'
export const NOT_APPLICABLE = 'n/a'

export type FootnoteKey = 'housingOrOffice' | 'terraced' | 'terracedOrTwoOffices' | 'twoTopStoreys'

export interface RequirementRow {
  key: 'topStorey' | 'otherStoreys' | 'underground' | 'separatingWalls' | 'plotBoundary' | 'fireCompartment' | 'topCeiling' | 'separatingFloors' | 'overUnderground'
  line: string
  values: Record<RequirementColumn, string>
  notes?: Partial<Record<RequirementColumn, FootnoteKey>>
}

const perColumn = (values: readonly [string, string, string, string, string, string]): Record<RequirementColumn, string> => {
  const [GK1, GK2, GK3, GK4, GK5_low, GK5_high] = values
  return { GK1, GK2, GK3, GK4, GK5_low, GK5_high }
}

export const FIRE_RESISTANCE: readonly RequirementRow[] = [
  { key: 'topStorey', line: '1.1', values: perColumn(['', 'R 30', 'R 30', 'R 30', 'R 60', 'R 60']), notes: { GK5_low: 'twoTopStoreys' } },
  { key: 'otherStoreys', line: '1.2', values: perColumn(['R 30', 'R 30', 'R 60', 'R 60', 'R 90', 'R 90 +A2']), notes: { GK1: 'housingOrOffice' } },
  { key: 'underground', line: '1.3', values: perColumn(['R 60', 'R 60', 'R 90 +A2', 'R 90 +A2', 'R 90 +A2', 'R 90 +A2']) },
  { key: 'separatingWalls', line: '2.2', values: perColumn(['', 'REI 30', 'REI 60', 'REI 60', 'REI 90', 'REI 90 +A2']) },
  { key: 'plotBoundary', line: '3.1', values: perColumn(['REI 60', 'REI 90', 'REI 90 +A2', 'REI 90 +A2', 'REI 90 +A2', 'REI 90 +A2']), notes: { GK2: 'terraced' } },
  { key: 'fireCompartment', line: '3.2', values: perColumn([NOT_APPLICABLE, 'REI 90', 'REI 90', 'REI 90', 'REI 90', 'REI 90 +A2']) },
  { key: 'topCeiling', line: '4.1', values: perColumn(['', 'R 30', 'R 30', 'R 30', 'R 60', 'R 60']) },
  { key: 'separatingFloors', line: '4.3', values: perColumn(['', 'REI 30', 'REI 60', 'REI 60', 'REI 90', 'REI 90 +A2']) },
  { key: 'overUnderground', line: '4.5', values: perColumn(['R 60', 'REI 60', 'REI 90 +A2', 'REI 90 +A2', 'REI 90 +A2', 'REI 90 +A2']), notes: { GK2: 'terracedOrTwoOffices' } },
]

export function requirementText(value: string, words: { and: string; none: string; notApplicable: string }): string {
  if (value === '') return words.none
  if (value === NOT_APPLICABLE) return words.notApplicable
  return value.replace(NON_COMBUSTIBLE, `${words.and} A2`)
}
