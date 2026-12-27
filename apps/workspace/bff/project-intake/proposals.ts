import { BUILDING_ID_IN_KEY, isBuildingId, type BuildingInstance } from '@/lib/project-profile/intake-building-keys'
import type { DocumentEvidence } from '@/lib/project-profile/evidence-schema'
import type { ProjectIntakeDefinition } from '@/lib/project-profile/intake-types'
import type { ProjectProfile } from '@/lib/project-profile/types'
import { buildingNameKey, buildingsOf, planBuildingOperation, type BuildingContext, type BuildingRefusal } from './buildings'
import { isBuildingClassKey } from './derivation-view'
import { questionForKey } from './needs'
import { planRecord, staticRefusal, type RecordContext } from './record'
import {
  MAX_INTAKE_BUILDINGS,
  MAX_PROPOSAL_VALUES,
  PROPOSAL_DISMISSED_KEY,
  type BuildingProposal,
  type DismissedValue,
  type InternalIntakeProposeResponse,
  type ProposalValueRefusalReason,
  type ProposedValue,
  type ProposedValueResult,
  type RecordResult,
  type RecordValue,
} from './types'

const PROBE_BUILDING = 'bldg1'

export const sameBuildingName = (a: string, b: string): boolean => nameKey(a) === nameKey(b)

function nameKey(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de')
}

export function buildingRelativeKey(key: string): string {
  const [base, ...rest] = key.split('@')
  return [base, ...(rest.length > 0 && isBuildingId(rest[0]) ? rest.slice(1) : rest)].join('@')
}

export function keyOnBuilding(relativeKey: string, buildingId: string): string {
  const [base, ...rest] = relativeKey.split('@')
  return [base, buildingId, ...rest].join('@')
}

export function proposalValueRefusal(
  value: RecordValue,
  screen: { definition: ProjectIntakeDefinition; readableFiles: ReadonlySet<string> }
): ProposalValueRefusalReason | null {
  const probe = keyOnBuilding(buildingRelativeKey(value.key), PROBE_BUILDING)
  if (probe === buildingNameKey(PROBE_BUILDING) || isBuildingClassKey(probe)) return 'unknown-key'
  if (questionForKey(screen.definition, probe)?.buildingId !== PROBE_BUILDING) return 'unknown-key'
  return staticRefusal({ ...value, key: probe }, { definition: screen.definition, dismissed: [], readableFiles: screen.readableFiles })
}

export type ScreenedProposalValue =
  | { key: string; held: ProposedValue; refusal: null }
  | { key: string; held: null; refusal: ProposalValueRefusalReason }

export interface ProposalInput {
  name: string
  evidence: DocumentEvidence
  values: readonly ScreenedProposalValue[]
}

export interface ProposalContext {
  readingId: string
  newId: () => string
}

export interface ProposalPlan {
  proposals: BuildingProposal[]
  result: InternalIntakeProposeResponse
}

export const dismissedProposal = (proposal: Pick<BuildingProposal, 'name'>): DismissedValue => ({
  key: PROPOSAL_DISMISSED_KEY,
  value: proposal.name,
})

const refused = (
  proposals: readonly BuildingProposal[],
  reason: NonNullable<InternalIntakeProposeResponse['reason']>,
  buildingId: string | null = null
): ProposalPlan => ({
  proposals: [...proposals],
  result: { outcome: 'refused', reason, proposalId: null, buildingId, values: [] },
})

const sameHeld = (a: ProposedValue, b: ProposedValue): boolean =>
  a.key === b.key && JSON.stringify(a.value) === JSON.stringify(b.value) && a.evidence.quote === b.evidence.quote

function withHeld(
  held: readonly ProposedValue[],
  values: readonly ScreenedProposalValue[]
): { values: ProposedValue[]; results: ProposedValueResult[] } {
  const kept = [...held]
  const results = values.map((entry): ProposedValueResult => {
    if (!entry.held) return { key: entry.key, outcome: 'refused', reason: entry.refusal }
    if (kept.some((existing) => sameHeld(existing, entry.held))) return { key: entry.key, outcome: 'held' }
    if (kept.length >= MAX_PROPOSAL_VALUES) return { key: entry.key, outcome: 'refused', reason: 'too-many' }
    kept.push(entry.held)
    return { key: entry.key, outcome: 'held' }
  })
  return { values: kept, results }
}

export function planProposal(
  proposals: readonly BuildingProposal[],
  buildings: readonly BuildingInstance[],
  dismissed: readonly DismissedValue[],
  input: ProposalInput,
  context: ProposalContext
): ProposalPlan {
  const named = (name: string) => sameBuildingName(name, input.name)
  if (dismissed.some((entry) => entry.key === PROPOSAL_DISMISSED_KEY && typeof entry.value === 'string' && named(entry.value))) {
    return refused(proposals, 'dismissed')
  }
  const building = buildings.find((candidate) => named(candidate.name))
  if (building) return refused(proposals, 'exists', building.id)
  const pending = proposals.find((proposal) => named(proposal.name))
  if (pending) {
    const merged = withHeld(pending.values, input.values)
    return {
      proposals: proposals.map((proposal) => (proposal === pending ? { ...pending, values: merged.values } : proposal)),
      result: { outcome: 'merged', proposalId: pending.id, buildingId: null, values: merged.results },
    }
  }
  if (proposals.length + buildings.length >= MAX_INTAKE_BUILDINGS) return refused(proposals, 'too-many')
  const held = withHeld([], input.values)
  const proposal: BuildingProposal = {
    id: context.newId(),
    name: input.name.trim(),
    evidence: input.evidence,
    readingId: context.readingId,
    values: held.values,
  }
  return {
    proposals: [...proposals, proposal],
    result: { outcome: 'proposed', proposalId: proposal.id, buildingId: null, values: held.results },
  }
}

function unclaimedDefault(profile: ProjectProfile, buildings: readonly BuildingInstance[]): boolean {
  if (buildings.length !== 1) return false
  const keys = [...Object.keys(profile.facts), ...Object.keys(profile.assumptions), ...profile.unknowns]
  return !keys.some((key) => BUILDING_ID_IN_KEY.test(key))
}

export interface ConfirmationContext extends BuildingContext {
  readableFiles: ReadonlySet<string>
  record: Omit<RecordContext, 'now' | 'readingId'>
}

export type ConfirmationPlan =
  | { ok: true; profile: ProjectProfile; buildingId: string; changedKeys: string[]; results: RecordResult[] }
  | { ok: false; refusal: BuildingRefusal }

function buildingFor(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  proposal: BuildingProposal,
  context: BuildingContext
): ReturnType<typeof planBuildingOperation> {
  const buildings = buildingsOf(profile, definition)
  const existing = buildings.find((building) => sameBuildingName(building.name, proposal.name))
  if (existing) return { ok: true, profile, buildingId: existing.id, changedKeys: [] }
  if (unclaimedDefault(profile, buildings)) {
    return planBuildingOperation(profile, definition, { action: 'rename', buildingId: buildings[0].id, name: proposal.name }, context)
  }
  return planBuildingOperation(profile, definition, { action: 'add', name: proposal.name }, context)
}

export function planProposalConfirmation(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  proposal: BuildingProposal,
  context: ConfirmationContext
): ConfirmationPlan {
  const building = buildingFor(profile, definition, proposal, context)
  if (!building.ok) return building
  const values = proposal.values.map((held) => {
    const key = keyOnBuilding(held.key, building.buildingId)
    const screened = { ...held, key }
    const refusal = staticRefusal(screened, { definition, dismissed: context.dismissed, readableFiles: context.readableFiles })
    return refusal ? { key, screened: null, refusal } : { key, screened, refusal: null }
  })
  const recorded = planRecord(building.profile, definition, values, {
    ...context.record,
    now: context.now,
    readingId: proposal.readingId,
  })
  return {
    ok: true,
    profile: recorded.profile,
    buildingId: building.buildingId,
    changedKeys: [...new Set([...building.changedKeys, ...recorded.changedKeys])],
    results: recorded.results,
  }
}

export function proposedBuildingsView(proposals: readonly BuildingProposal[]) {
  return proposals.slice(0, MAX_INTAKE_BUILDINGS).map((proposal) => ({
    id: proposal.id,
    name: proposal.name.slice(0, 200),
    evidence: proposal.evidence,
    values: proposal.values.length,
  }))
}
