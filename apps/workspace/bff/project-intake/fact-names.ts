import { BUILDING_ID_PREFIX, BUILDING_NAME_FACT, answerKeyFor, defaultBuildings, isBuildingId } from '@/lib/project-profile/intake-building-keys'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import {
  PROCEDURE_DATE_KEYS,
  PROCEDURE_DATE_QUESTIONS,
  PROCEDURE_DATE_WORDS,
  PROCEDURE_IDS,
  PROJECT_BASIS_STAGE,
  type ProcedureDateKey,
  procedureDateKey,
} from '@/lib/project-profile/intake-stages/project-basis'
import type { ProjectIntakeDefinition, ProjectIntakeOption, ProjectIntakeQuestion } from '@/lib/project-profile/intake-types'
import { DERIVATION_RULES } from '@/lib/project-profile/evidence-schema'

export type FactScope = 'project' | 'procedure' | 'building' | 'zone'

export interface FactWriter {
  question: ProjectIntakeQuestion
  scope: FactScope
  uses: readonly string[] | null
  stage: string
}

export type FactValue =
  | { type: 'number' }
  | { type: 'boolean' }
  | { type: 'text' }
  | { type: 'day'; or?: string }
  | { type: 'one_of'; options: string[] }
  | { type: 'list_of'; options: string[] }

export interface ProfileFactName {
  name: string
  scope: FactScope
  uses?: string[]
  key: string
  value: FactValue
  derivedFrom?: string[]
}

export interface ProfileFactNames {
  buildingPrefix: string
  procedures: string[]
  facts: ProfileFactName[]
}

export function zoneUses(definition: ProjectIntakeDefinition): ProjectIntakeOption[] {
  return definition.stages.flatMap((stage) => stage.questions).find((question) => question.id === 'D0')?.options ?? []
}

export function undecidedValueOf(options: readonly ProjectIntakeOption[]): string {
  return options.some((option) => option.value === 'undecided') ? 'undecided' : 'open'
}

export function factWriters(definition: ProjectIntakeDefinition): FactWriter[] {
  const allUses = zoneUses(definition).map((option) => option.value)
  const procedure = PROCEDURE_DATE_QUESTIONS.map((question) => ({
    question,
    scope: 'procedure' as const,
    uses: null,
    stage: PROJECT_BASIS_STAGE.id,
  }))
  return [
    ...procedure,
    ...definition.stages.flatMap((stage) => [
      ...stage.questions.map((question) => ({
        question,
        scope: stage.scope === 'building' ? ('building' as const) : ('project' as const),
        uses: null,
        stage: stage.id,
      })),
      ...(stage.zoneCommon ?? []).map((question) => ({ question, scope: 'zone' as const, uses: allUses, stage: stage.id })),
      ...Object.entries(stage.zoneDefinitions ?? {}).flatMap(([use, zone]) =>
        zone.questions.map((question) => ({ question, scope: 'zone' as const, uses: [use], stage: stage.id }))
      ),
    ]),
  ]
}

const FACT_PATH = /^\/facts\/([^/]+)/

const factNameOf = (question: ProjectIntakeQuestion): string | null => FACT_PATH.exec(question.writesTo ?? '')?.[1] ?? null

const FIRST_BUILDING = defaultBuildings()[0].id

function procedureDate(name: string): ProcedureDateKey {
  const date = PROCEDURE_DATE_KEYS.find((key) => key === name)
  if (!date) throw new Error(`${name} is written per procedure but is not a procedure date`)
  return date
}

function keyFor(name: string, scope: FactScope, uses: readonly string[] | null): string {
  if (scope === 'procedure') return procedureDateKey(procedureDate(name))
  if (scope === 'project') return name
  return answerKeyFor(name, FIRST_BUILDING, scope === 'zone' ? uses?.[0] : undefined)
}

function choices(question: ProjectIntakeQuestion): string[] {
  const options = question.options ?? []
  const undecided = undecidedValueOf(options)
  return options.filter((option) => option.value !== undecided).map((option) => option.value)
}

function valueOf(question: ProjectIntakeQuestion, name: string, scope: FactScope): FactValue | null {
  if (scope === 'procedure') {
    const word = PROCEDURE_DATE_WORDS[procedureDate(name)]
    return word ? { type: 'day', or: word } : { type: 'day' }
  }
  switch (question.type) {
    case 'single_select':
      return { type: 'one_of', options: choices(question) }
    case 'multi_select':
      return { type: 'list_of', options: choices(question) }
    case 'boolean':
    case 'yes_no_open':
      return { type: 'boolean' }
    case 'number':
    case 'number_tri':
      return { type: 'number' }
    case 'text':
    case 'textarea':
      return { type: 'text' }
    default:
      return null
  }
}

function writtenFacts(definition: ProjectIntakeDefinition): ProfileFactName[] {
  return factWriters(definition).flatMap(({ question, scope, uses }) => {
    const name = factNameOf(question)
    const value = name ? valueOf(question, name, scope) : null
    if (!name || !value) return []
    return [{ name, scope, ...(uses ? { uses: [...uses] } : {}), key: keyFor(name, scope, uses), value }]
  })
}

const isDerivationRule = (rule: string | undefined): rule is (typeof DERIVATION_RULES)[number] =>
  (DERIVATION_RULES as readonly string[]).includes(rule ?? '')

function derivedFacts(definition: ProjectIntakeDefinition): ProfileFactName[] {
  return factWriters(definition).flatMap(({ question, scope }) => {
    const rule = question.derives
    if (!isDerivationRule(rule) || scope !== 'building') return []
    const derivedFrom = factWriters(definition)
      .filter((writer) => writer.question.feeds === rule)
      .flatMap((writer) => factNameOf(writer.question) ?? [])
    return [{ name: rule, scope, key: keyFor(rule, scope, null), value: { type: 'number' as const }, derivedFrom }]
  })
}

const BUILDING_NAME: ProfileFactName = {
  name: BUILDING_NAME_FACT,
  scope: 'building',
  key: keyFor(BUILDING_NAME_FACT, 'building', null),
  value: { type: 'text' },
}

export function profileFactNames(definition: ProjectIntakeDefinition): ProfileFactNames {
  return {
    buildingPrefix: BUILDING_ID_PREFIX,
    procedures: [...PROCEDURE_IDS],
    facts: [...writtenFacts(definition), BUILDING_NAME, ...derivedFacts(definition)],
  }
}

export type ProfileFacts = Readonly<Record<string, { value?: unknown } | undefined>>

export interface FactPlace {
  building?: string
  use?: string
  procedure?: string
}

const INTAKE_FACTS = profileFactNames(projectIntakeDefinitionV1)

export function intakeFact(name: string): ProfileFactName {
  const fact = INTAKE_FACTS.facts.find((entry) => entry.name === name)
  if (!fact) throw new Error(`${name} is no fact the intake defines: see profileFactNames()`)
  return fact
}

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
