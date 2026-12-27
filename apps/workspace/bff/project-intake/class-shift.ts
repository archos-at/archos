import { buildingClassFacts, candidateMeanings, classifyWithTable } from '@/lib/base-knowledge/rulesets/building-class'
import { evaluateDecisionTable } from '@/lib/base-knowledge/rulesets/decision-table'
import { evaluateExpression, scopeOf, type Facts } from '@/lib/base-knowledge/rulesets/expression'
import type { DecisionTable } from '@/lib/base-knowledge/wire/ruleset'
import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'
import type { ClassificationOutcome } from './classification-wire'
import type { BuildingClassification } from './setup-scope'
import type { ClassShift, CrossedLimit } from './types'

export type ClassInputs = Record<string, ProjectPrimitiveValue | undefined>

export function outcomeOf(classification: BuildingClassification, inputs: ClassInputs): ClassificationOutcome {
  const { table, derivation, definitions } = classification
  const facts = buildingClassFacts(table, inputs, definitions.facts)
  const result = classifyWithTable(table, derivation, inputs, definitions.facts)
  const evaluated = evaluateDecisionTable(table, facts)
  const possible =
    evaluated.status === 'undetermined' && evaluated.reason === 'unknown_inputs'
      ? candidateMeanings(evaluated.candidates, derivation).map(({ value, hochhaus, applicable }) => ({
          value,
          highRise: hochhaus,
          applicable,
        }))
      : []
  return {
    value: result.value,
    highRise: result.hochhaus,
    applicable: result.applicable,
    inputs: { ...facts },
    missing: result.missing,
    possible,
  }
}

const valueAt = (profile: ProjectProfile, key: string) => profile.facts[key]?.value ?? profile.assumptions[key]?.value

export function existingInputsOf(
  profile: ProjectProfile,
  classification: BuildingClassification,
  planned: ClassInputs,
  request: { buildingId: string; existing?: ClassInputs }
): ClassInputs | null {
  const isExisting = valueAt(profile, `construction_status@${request.buildingId}`) === 'existing'
  if (!isExisting && !request.existing) return null
  const existing: ClassInputs = { ...planned }
  for (const fact of classification.definitions.facts) {
    if (!fact.existingKey || !(fact.key in planned)) continue
    existing[fact.key] = valueAt(profile, `${fact.existingKey}@${request.buildingId}`) ?? undefined
  }
  return { ...existing, ...request.existing }
}

export function shiftOf(existing: ClassificationOutcome | null, planned: ClassificationOutcome) {
  if (!existing) return null
  const decided = (outcome: ClassificationOutcome) => outcome.missing.length === 0
  const same = (a: ClassificationOutcome, b: ClassificationOutcome) =>
    a.value === b.value && a.highRise === b.highRise && a.applicable === b.applicable
  return {
    changed: decided(existing) && decided(planned) ? !same(existing, planned) : null,
    differingInputs: Object.keys(planned.inputs).filter(
      (key) => JSON.stringify(planned.inputs[key]) !== JSON.stringify(existing.inputs[key])
    ),
  }
}

const COMPARISONS = new Set(['<', '<=', '>', '>='])

type Limit = { key: string; limit: number; node: unknown }

function holds(node: unknown, scope: ReturnType<typeof scopeOf>): boolean | null {
  const result = evaluateExpression(node, scope)
  return result.known ? result.value === true : null
}

function limitOf(node: unknown): Limit | null {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return null
  const [op, raw] = Object.entries(node)[0] ?? []
  if (!op || !COMPARISONS.has(op) || !Array.isArray(raw) || raw.length !== 2) return null
  const [left, right] = raw as unknown[]
  const variable = (side: unknown) =>
    side !== null && typeof side === 'object' && 'var' in side && typeof side.var === 'string' ? side.var : null
  if (variable(left) && typeof right === 'number') return { key: variable(left) as string, limit: right, node }
  if (variable(right) && typeof left === 'number') return { key: variable(right) as string, limit: left, node }
  return null
}

function flippedLimits(node: unknown, from: ReturnType<typeof scopeOf>, to: ReturnType<typeof scopeOf>, wasTrue: boolean): Limit[] {
  const leaf = limitOf(node)
  if (leaf) return holds(node, from) === wasTrue && holds(node, to) === !wasTrue ? [leaf] : []
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return []
  const [op, raw] = Object.entries(node)[0] ?? []
  const children = Array.isArray(raw) ? raw : [raw]
  if (op === 'and') return children.flatMap((child) => flippedLimits(child, from, to, wasTrue))
  if (op === 'or' && holds(node, from) === wasTrue && holds(node, to) === !wasTrue)
    return children.flatMap((child) => flippedLimits(child, from, to, wasTrue))
  return []
}

function rowWhen(table: DecisionTable, facts: Facts): unknown {
  const result = evaluateDecisionTable(table, facts)
  if (result.status !== 'decided' || result.rowId === null) return null
  return table.rows.find((row) => row.id === result.rowId)?.when ?? null
}

export function crossedLimits(table: DecisionTable, existing: Facts, planned: Facts, buildingId: string): CrossedLimit[] {
  const from = scopeOf(table.inputs, existing)
  const to = scopeOf(table.inputs, planned)
  const left = flippedLimits(rowWhen(table, existing), from, to, true)
  const entered = flippedLimits(rowWhen(table, planned), from, to, false)
  const seen = new Set<string>()
  return [...left, ...entered].flatMap(({ key, limit }) => {
    const before = existing[key]
    const after = planned[key]
    const id = `${key}:${limit}`
    if (seen.has(id) || typeof before !== 'number' || typeof after !== 'number') return []
    seen.add(id)
    return [{ key: `${key}@${buildingId}`, existing: before, planned: after, limit }]
  })
}

const rankOf = (outcome: ClassificationOutcome): number | null =>
  !outcome.applicable ? null : outcome.highRise ? Number.POSITIVE_INFINITY : outcome.value

export function classShiftFor(
  profile: ProjectProfile,
  classification: BuildingClassification,
  buildingId: string,
  plannedInputs: ClassInputs
): ClassShift | null {
  const existingValues = existingInputsOf(profile, classification, plannedInputs, { buildingId })
  if (!existingValues) return null
  const planned = outcomeOf(classification, plannedInputs)
  const existing = outcomeOf(classification, existingValues)
  if (shiftOf(existing, planned)?.changed !== true) return null
  const before = rankOf(existing)
  const after = rankOf(planned)
  if (before === null || after === null || after <= before) return null
  return {
    existing: { value: existing.value, highRise: existing.highRise },
    crossed: crossedLimits(classification.table, existing.inputs, planned.inputs, buildingId),
  }
}
