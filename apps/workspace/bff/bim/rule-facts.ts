import { factKey, valuesByBuilding, type ProfileFacts } from '@/lib/project-intake/fact-names'
import { buildingClassNumber } from '@/lib/project-profile/answer-bindings'
import type { BimMainUse } from './query-schema'

export interface BimRuleFacts {
  buildingClass: number | null
  mainUse: BimMainUse | null
}

export const BIM_MAIN_USE_OF_USE: Readonly<Record<string, BimMainUse | null>> = {
  residential: 'residential',
  office: 'office',
  retail: null,
  catering: null,
  lodging: 'lodging',
  assembly: 'assembly',
  education: null,
  healthcare: 'healthcare',
  production: 'manufacturing',
  garage: null,
  agriculture: 'agriculture',
  technical: null,
}

const LOWEST_CLASS = 1
const HIGHEST_CLASS = 5

function classOf(value: unknown): number | null {
  const number = buildingClassNumber(value)
  return number !== null && number >= LOWEST_CLASS && number <= HIGHEST_CLASS ? number : null
}

const isUse = (use: unknown): use is string => typeof use === 'string' && Object.hasOwn(BIM_MAIN_USE_OF_USE, use)

function largestUse(facts: ProfileFacts, building: string, uses: readonly string[]): string | null {
  const areas = uses.map((use) => ({ use, area: facts[factKey('zone_area', { building, use })]?.value }))
  if (!areas.every((entry) => typeof entry.area === 'number')) return null
  const [first, second] = [...areas].sort((a, b) => Number(b.area) - Number(a.area))
  return Number(first.area) > Number(second.area) ? first.use : null
}

function mainUseOf(facts: ProfileFacts, building: string, value: unknown): BimMainUse | null {
  const uses = Array.isArray(value) ? value : []
  if (uses.length === 0 || !uses.every(isUse)) return null
  const main = uses.length === 1 ? uses[0] : largestUse(facts, building, uses)
  return main === null ? null : BIM_MAIN_USE_OF_USE[main]
}

function agreed<T>(values: readonly (T | null)[]): T | null {
  const [first] = values
  return first !== undefined && first !== null && values.every((value) => value === first) ? first : null
}

export function bimRuleFacts(facts: ProfileFacts): BimRuleFacts {
  const classes = [...valuesByBuilding(facts, 'building_class').values()].map(classOf)
  const uses = [...valuesByBuilding(facts, 'uses')].map(([building, value]) => mainUseOf(facts, building, value))
  return { buildingClass: agreed(classes), mainUse: agreed(uses) }
}
