import { isBuildingId } from '@/lib/project-profile/intake-building-keys'
import type { ProfileFactName, ProfileFactNames } from './fact-names'
import generatedFactNames from './profile-fact-names.json'

export type ProfileFacts = Readonly<Record<string, { value?: unknown } | undefined>>

export interface FactPlace {
  building?: string
  use?: string
  procedure?: string
}

const INTAKE_FACTS = generatedFactNames as ProfileFactNames

export function intakeFact(name: string): ProfileFactName {
  const fact = INTAKE_FACTS.facts.find((entry) => entry.name === name)
  if (!fact) throw new Error(`${name} is no fact the intake defines: see profileFactNames()`)
  return fact
}

export const derivedFactNames = (): string[] => INTAKE_FACTS.facts.filter((fact) => fact.derivedFrom).map((fact) => fact.name)

export function factForm(name: string): string {
  const fact = intakeFact(name)
  const building = `${INTAKE_FACTS.buildingPrefix}N`
  switch (fact.scope) {
    case 'project':
      return fact.name
    case 'procedure':
      return `${fact.name}@${INTAKE_FACTS.procedures.join('|')}`
    case 'building':
      return `${fact.name}@${building}`
    case 'zone':
      return `${fact.name}@${building}@<use>`
  }
}

function placeFits(fact: ProfileFactName, { building, use, procedure }: FactPlace): boolean {
  const inBuilding = building !== undefined && isBuildingId(building)
  switch (fact.scope) {
    case 'project':
      return building === undefined && use === undefined && procedure === undefined
    case 'procedure':
      return building === undefined && use === undefined && procedure !== undefined && INTAKE_FACTS.procedures.includes(procedure)
    case 'building':
      return inBuilding && use === undefined && procedure === undefined
    case 'zone':
      return inBuilding && use !== undefined && (fact.uses ?? []).includes(use) && procedure === undefined
  }
}

export function factKey(name: string, place: FactPlace = {}): string {
  const fact = intakeFact(name)
  if (!placeFits(fact, place)) throw new Error(`the intake reads ${name} as ${factForm(name)}, not at ${JSON.stringify(place)}`)
  return [name, place.procedure ?? place.building, place.use].filter((part) => part !== undefined).join('@')
}

export function valuesByBuilding(facts: ProfileFacts, name: string): Map<string, unknown> {
  if (intakeFact(name).scope !== 'building') throw new Error(`${name} is not a fact of a building: the intake reads it as ${factForm(name)}`)
  const values = new Map<string, unknown>()
  for (const [key, entry] of Object.entries(facts)) {
    const [base, building, ...rest] = key.split('@')
    if (base === name && rest.length === 0 && building !== undefined && isBuildingId(building)) values.set(building, entry?.value)
  }
  return values
}
