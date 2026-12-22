import data from '../data/building-class.json'
import { format } from '../i18n/format'
import { criteria, decide, type Criterion, type DecisionTable, type Facts } from './decision-table'

export const POSITIONS = ['freestanding', 'attached', 'terraced'] as const
export type Position = (typeof POSITIONS)[number]

export interface Building {
  position: Position
  accessThreeSides: boolean
  storeys: number
  escapeLevel: number
  grossFloorArea: number
  dwellings: number
  businesses: number
  unitOver400: boolean
}

export const CLASS_IDS = ['GK1', 'GK2', 'GK3', 'GK4', 'GK5', 'high_rise'] as const
export type ClassId = (typeof CLASS_IDS)[number]

export const REQUIREMENT_COLUMNS = ['GK1', 'GK2', 'GK3', 'GK4', 'GK5_low', 'GK5_high'] as const
export type RequirementColumn = (typeof REQUIREMENT_COLUMNS)[number]

export const EXAMPLE_BUILDING: Building = {
  position: 'freestanding',
  accessThreeSides: true,
  storeys: 2,
  escapeLevel: 3,
  grossFloorArea: 336,
  dwellings: 2,
  businesses: 0,
  unitOver400: false,
}

const table: DecisionTable = data

export function factsOf(building: Building): Facts {
  const uses = [
    ...(building.dwellings > 0 ? ['residential'] : []),
    ...(building.businesses > 0 ? ['office'] : []),
  ]
  return {
    building_type: 'building',
    building_position: building.position,
    access_three_sides: building.accessThreeSides,
    storeys_above_ground: building.storeys,
    escape_level_m: building.escapeLevel,
    gfa_above_ground: building.grossFloorArea,
    use_units: building.dwellings + building.businesses,
    units_over_400: building.unitOver400,
    uses,
  }
}

const classIdOf = (outcome: string): ClassId => {
  const id = CLASS_IDS.find((candidate) => candidate === outcome.split(':').at(-1))
  if (!id) throw new Error(`the decision table answers ${outcome}, which the page has no text for`)
  return id
}

export function classify(building: Building): ClassId {
  const outcome = decide(table, factsOf(building))
  if (outcome === undefined) throw new Error('a building with every fact always has a class')
  return classIdOf(outcome)
}

export interface Step {
  id: ClassId
  criteria: Criterion[]
}

export function stepsTo(building: Building): Step[] {
  const facts = factsOf(building)
  const steps = table.rows
    .filter((row) => row.id !== 'no-building' && row.id !== 'high-rise')
    .map((row) => ({ id: classIdOf(row.then), criteria: criteria(row.when, facts) }))
  const reached = steps.findIndex((step) => step.criteria.every((criterion) => criterion.met))
  return reached === -1 ? steps : steps.slice(0, reached + 1)
}

export function requirementColumn(building: Building): RequirementColumn | null {
  const id = classify(building)
  if (id === 'high_rise') return null
  if (id !== 'GK5') return id
  return building.storeys <= 6 ? 'GK5_low' : 'GK5_high'
}

const isPosition = (value: string | null): value is Position => POSITIONS.some((position) => position === value)

const count = (value: string | null, fallback: number, least: number): number => {
  const parsed = Number.parseFloat((value ?? '').replace(',', '.'))
  return Number.isFinite(parsed) && parsed >= least ? parsed : fallback
}

const PARAMETERS = {
  position: 'p',
  accessThreeSides: 'a',
  storeys: 'g',
  escapeLevel: 'f',
  grossFloorArea: 'b',
  dwellings: 'w',
  businesses: 'n',
  unitOver400: 'x',
} as const satisfies Record<keyof Building, string>

export function toQuery(building: Building): string {
  const query = new URLSearchParams()
  for (const [key, parameter] of Object.entries(PARAMETERS)) {
    const value = building[key as keyof Building]
    query.set(parameter, typeof value === 'boolean' ? String(Number(value)) : String(value))
  }
  return query.toString()
}

export function fromQuery(search: string, fallback: Building = EXAMPLE_BUILDING): Building {
  const query = new URLSearchParams(search)
  const read = (key: keyof Building) => query.get(PARAMETERS[key])
  const flag = (key: 'accessThreeSides' | 'unitOver400') => (read(key) === null ? fallback[key] : read(key) === '1')
  const position = read('position')
  return {
    position: isPosition(position) ? position : fallback.position,
    accessThreeSides: flag('accessThreeSides'),
    storeys: Math.round(count(read('storeys'), fallback.storeys, 1)),
    escapeLevel: count(read('escapeLevel'), fallback.escapeLevel, 0),
    grossFloorArea: count(read('grossFloorArea'), fallback.grossFloorArea, 1),
    dwellings: Math.round(count(read('dwellings'), fallback.dwellings, 0)),
    businesses: Math.round(count(read('businesses'), fallback.businesses, 0)),
    unitOver400: flag('unitOver400'),
  }
}

export interface ExplanationCopy {
  short: Record<ClassId, string>
  criteria: Record<string, string>
  not: string
  reached: string
  highRise: string
  remaining: string
}

export interface Reason {
  heading: string
  items: { text: string; met: boolean }[]
}

export function explain(building: Building, copy: ExplanationCopy): Reason[] {
  const id = classify(building)
  const final = (text: string): Reason => ({ heading: format(copy.reached, { id: copy.short[id] }), items: [{ text, met: true }] })
  if (id === 'high_rise') return [final(copy.highRise)]
  const reasons = stepsTo(building).map((step) => ({
    heading: format(step.id === id ? copy.reached : copy.not, { id: copy.short[step.id] }),
    items: step.criteria
      .filter((criterion) => step.id === id || !criterion.met)
      .map(({ key, limit, met }) => ({ text: format(copy.criteria[key], { limit: limit ?? '' }), met: Boolean(met) })),
  }))
  return id === 'GK5' ? [...reasons, final(copy.remaining)] : reasons
}
