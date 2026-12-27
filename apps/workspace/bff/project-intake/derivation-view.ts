import { isDeepStrictEqual } from 'node:util'
import { gateNamesLaw } from '@/lib/base-knowledge/wire/project-law'
import type { GateState } from '@/lib/base-knowledge/wire/vocab'
import { answersFromProfile } from '@/lib/project-profile/intake-profile'
import type { ProjectIntakeDefinition } from '@/lib/project-profile/intake-types'
import type { DerivationEvidence, DerivationInput, ProfileAlternative } from '@/lib/project-profile/evidence-schema'
import type { ProjectProfile } from '@/lib/project-profile/types'
import { classShiftFor } from './class-shift'
import { deriveBuildingClass } from './derivations'
import { buildingClassInputsFor } from './needs'
import {
  BUILDING_CLASS_RULE,
  buildingClassificationOf,
  classificationInputs,
  setupScopeOf,
  type BuildingClassification,
  type SetupScopeOptions,
} from './setup-scope'
import { sameProfileValue, suggestedAssumption, withAlternative } from './profile-edits'
import type { DerivationView, DismissedValue } from './types'

export const buildingClassKey = (buildingId: string): string => `building_class@${buildingId}`

export const isBuildingClassKey = (key: string): boolean => key.split('@')[0] === 'building_class'

export const derivedReason = (citation: string): string => `Abgeleitet: ${citation}`

export function classificationFor(
  profile: ProjectProfile,
  options: SetupScopeOptions
): BuildingClassification | null {
  if (options.lawWithheld) return null
  return buildingClassificationOf(setupScopeOf(profile, options))
}

export function withoutDerivedClasses(profile: ProjectProfile, definition: ProjectIntakeDefinition): ProjectProfile {
  let current = profile
  for (const buildingId of buildingIdsOf(profile, definition)) {
    current = withoutDerivedClass(current, buildingClassKey(buildingId)).profile
  }
  return current
}

export function profileAsTheLawShows(profile: ProjectProfile, definition: ProjectIntakeDefinition, gate: GateState | null): ProjectProfile {
  return gate === null || gateNamesLaw(gate) ? profile : withoutDerivedClasses(profile, definition)
}

export function buildingIdsOf(profile: ProjectProfile, definition: ProjectIntakeDefinition): string[] {
  return answersFromProfile(profile, definition).buildings.map((building) => building.id)
}

export function deriveForBuilding(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  buildingId: string,
  classification: BuildingClassification
): DerivationView {
  const known = buildingClassInputsFor(profile, definition, buildingId, classificationInputs(classification))
  const inputs: DerivationInput[] = []
  for (const [input, value] of Object.entries(known)) {
    if (value === undefined) continue
    const key = `${input}@${buildingId}`
    inputs.push({ key, value, suggested: !(key in profile.facts) })
  }
  const result = deriveBuildingClass(classification, known)
  const shift = classShiftFor(profile, classification, buildingId, known)
  return {
    buildingId: buildingId,
    rule: BUILDING_CLASS_RULE,
    citation: classification.derivation.citation,
    value: result.value,
    highRise: result.hochhaus,
    inputs,
    missing: [...result.missing],
    ...(shift ? { shift } : {}),
  }
}

export function deriveAll(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  options: SetupScopeOptions
): DerivationView[] {
  const classification = classificationFor(profile, options)
  if (!classification) return []
  return buildingIdsOf(profile, definition).map((buildingId) =>
    deriveForBuilding(profile, definition, buildingId, classification)
  )
}

export function buildingsTouchedBy(
  keys: Iterable<string>,
  allBuildings: readonly string[],
  inputs: readonly string[]
): string[] {
  const touched = new Set<string>()
  for (const key of keys) {
    const [base, scope] = key.split('@')
    if (!inputs.includes(base)) continue
    if (!scope) return [...allBuildings]
    if (allBuildings.includes(scope)) touched.add(scope)
  }
  return allBuildings.filter((buildingId) => touched.has(buildingId))
}

function derivationEvidence(view: DerivationView): DerivationEvidence {
  return { kind: 'derivation', rule: view.rule, citation: view.citation, inputs: view.inputs }
}

export const isDerived = (alternative: ProfileAlternative) => alternative.evidence.some((entry) => entry.kind === 'derivation')

interface DerivedChange {
  profile: ProjectProfile
  changed: boolean
}

function withoutDerivedSuggestion(profile: ProjectProfile, key: string): DerivedChange {
  const current = profile.assumptions[key]
  const derived = current?.source === 'agent_suggested' && (current.evidence ?? []).some((entry) => entry.kind === 'derivation')
  if (!derived) return { profile, changed: false }
  const assumptions = { ...profile.assumptions }
  delete assumptions[key]
  return { profile: { ...profile, assumptions }, changed: true }
}

function withAlternatives(profile: ProjectProfile, key: string, alternatives: ProfileAlternative[]): DerivedChange {
  const fact = profile.facts[key]
  if (isDeepStrictEqual(alternatives, fact.alternatives ?? [])) return { profile, changed: false }
  return { profile: { ...profile, facts: { ...profile.facts, [key]: { ...fact, alternatives } } }, changed: true }
}

function withoutDerivedClass(profile: ProjectProfile, key: string): DerivedChange {
  const suggestion = withoutDerivedSuggestion(profile, key)
  const fact = suggestion.profile.facts[key]
  if (!fact) return suggestion
  const stated = withAlternatives(suggestion.profile, key, (fact.alternatives ?? []).filter((entry) => !isDerived(entry)))
  return { profile: stated.profile, changed: suggestion.changed || stated.changed }
}

function withDerivedAlternative(profile: ProjectProfile, key: string, value: number, evidence: DerivationEvidence, now: string): DerivedChange {
  const held = profile.facts[key].alternatives ?? []
  const recordedAt = held.find((entry) => isDerived(entry) && sameProfileValue(entry.value, value))?.recordedAt ?? now
  return withAlternatives(profile, key, withAlternative(held.filter((entry) => !isDerived(entry)), value, evidence, recordedAt))
}

export interface DerivedClassOptions extends SetupScopeOptions {
  dismissed?: readonly DismissedValue[]
}

export function withDerivedClass(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  buildingId: string,
  now: string,
  options: DerivedClassOptions
): DerivedChange {
  const key = buildingClassKey(buildingId)
  const classification = classificationFor(profile, options)
  if (!classification) return withoutDerivedClass(profile, key)
  const view = deriveForBuilding(profile, definition, buildingId, classification)
  const { value } = view
  if (value === null || options.dismissed?.some((entry) => entry.key === key && sameProfileValue(entry.value, value))) {
    return withoutDerivedClass(profile, key)
  }
  const evidence = derivationEvidence(view)

  const fact = profile.facts[key]
  if (fact) {
    return sameProfileValue(fact.value, value) ? withoutDerivedClass(profile, key) : withDerivedAlternative(profile, key, value, evidence, now)
  }

  const current = profile.assumptions[key]
  if (current && sameProfileValue(current.value, value) && isDeepStrictEqual(current.evidence, [evidence])) {
    return { profile, changed: false }
  }
  const next = {
    ...suggestedAssumption(value, derivedReason(view.citation), [evidence], now),
    ...(current?.alternatives?.length ? { alternatives: current.alternatives } : {}),
  }
  return { profile: { ...profile, assumptions: { ...profile.assumptions, [key]: next } }, changed: true }
}
