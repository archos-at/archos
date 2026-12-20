/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { projectIntakeDefinitionV1 as definition } from '@/lib/project-profile/intake-definition'
import { emptyProjectProfile } from '@/lib/project-profile/patch-engine'
import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'
import { AT_SETUP_RECORDS } from './at-setup.fixtures'
import { buildingsOf } from './buildings'
import {
  buildingRelativeKey,
  dismissedProposal,
  planProposal,
  planProposalConfirmation,
  proposalValueRefusal,
  proposedBuildingsView,
  type ConfirmationContext,
  type ProposalInput,
  type ScreenedProposalValue,
} from './proposals'
import { MAX_INTAKE_BUILDINGS, type BuildingProposal, type DismissedValue, type RecordValue } from './types'

const NOW = '2026-12-07T09:00:00.000Z'
const READING = 'intake-job-1'
const FILE = 'Baubeschreibung_Testgasse.pdf'
const evidence = (quote: string) => ({ kind: 'document' as const, fileName: FILE, page: 1, quote })

const held = (key: string, value: ProjectPrimitiveValue, quote = 'Haus B – Hofhaus'): ScreenedProposalValue => ({
  key,
  held: { key, value, evidence: evidence(quote), reason: `${FILE}, S. 1: „${quote}"` },
  refusal: null,
})

const TURM_VALUES = [
  held('building_type', 'building', 'Haus A – Turm'),
  held('storeys_above_ground', 9, 'Haus A – Turm: 9 OG'),
  held('escape_level_m', 25, 'Fluchtniveau 25,0 m'),
  held('gfa_above_ground', 4500, '4.500 m² BGF'),
]

let ids = 0
const context = { readingId: READING, newId: () => `proposal-0000000${(ids += 1)}` }

const input = (name: string, values: readonly ScreenedProposalValue[] = []): ProposalInput => ({
  name,
  evidence: evidence(`${name}: …`),
  values,
})

function propose(
  name: string,
  values: readonly ScreenedProposalValue[] = [],
  proposals: readonly BuildingProposal[] = [],
  profile: ProjectProfile = emptyProjectProfile(),
  dismissed: readonly DismissedValue[] = []
) {
  return planProposal(proposals, buildingsOf(profile, definition), dismissed, input(name, values), context)
}

function profileWith(facts: Record<string, ProjectPrimitiveValue>): ProjectProfile {
  const profile = emptyProjectProfile()
  for (const [key, value] of Object.entries(facts)) {
    profile.facts[key] = { value, confidence: 'confirmed', source: 'onboarding', updatedAt: NOW }
  }
  return profile
}

const confirmation: ConfirmationContext = {
  userId: 'user_1',
  now: NOW,
  dismissed: [],
  readableFiles: new Set([FILE]),
  record: { needs: { mode: 'active', dismissed: [], records: AT_SETUP_RECORDS }, records: AT_SETUP_RECORDS },
}

function confirm(profile: ProjectProfile, proposal: BuildingProposal, context: ConfirmationContext = confirmation) {
  const planned = planProposalConfirmation(profile, definition, proposal, context)
  if (!planned.ok) throw new Error(`refused: ${planned.refusal}`)
  return planned
}

const keysOf = (profile: ProjectProfile) => [
  ...Object.keys(profile.facts),
  ...Object.keys(profile.assumptions),
  ...profile.unknowns,
]

describe('a proposed building', () => {
  it('is held beside the profile with its name, quote, source and values, and creates no building', () => {
    const profile = emptyProjectProfile()
    const plan = propose('Haus A – Turm', TURM_VALUES, [], profile)

    expect(plan.result).toMatchObject({ outcome: 'proposed', proposalId: 'proposal-00000001', buildingId: null })
    expect(plan.result.values.map((value) => value.outcome)).toEqual(['held', 'held', 'held', 'held'])
    expect(plan.proposals).toEqual([
      expect.objectContaining({ name: 'Haus A – Turm', readingId: READING, evidence: evidence('Haus A – Turm: …') }),
    ])
    expect(keysOf(profile)).toEqual([])
    expect(buildingsOf(profile, definition)).toEqual([{ id: 'bldg1', name: 'Bauwerk 1' }])
    expect(proposedBuildingsView(plan.proposals)).toEqual([
      { id: 'proposal-00000001', name: 'Haus A – Turm', evidence: evidence('Haus A – Turm: …'), values: 4 },
    ])
  })

  it('takes a second call in the same name as more values for the same proposal, without twins', () => {
    const first = propose('Haus B – Hofhaus', [held('escape_level_m', 7)])
    const again = propose('haus b –  Hofhaus ', [held('escape_level_m', 7), held('storeys_above_ground', 3)], first.proposals)

    expect(again.result).toMatchObject({ outcome: 'merged', proposalId: first.result.proposalId })
    expect(again.proposals).toHaveLength(1)
    expect(again.proposals[0].values.map((value) => value.key)).toEqual(['escape_level_m', 'storeys_above_ground'])
  })

  it('is refused once a person dismissed that name, by this reading or any later one', () => {
    const dismissed = [dismissedProposal({ name: 'Haus B – Hofhaus' })]
    const plan = propose('HAUS B – HOFHAUS', [held('escape_level_m', 7)], [], emptyProjectProfile(), dismissed)

    expect(plan.result).toEqual({ outcome: 'refused', reason: 'dismissed', proposalId: null, buildingId: null, values: [] })
    expect(plan.proposals).toEqual([])
  })

  it('is refused for a building the project has, naming it so the values go on its key', () => {
    const plan = propose('Haus B', [], [], profileWith({ 'building_name@bldg2': 'Haus B', 'building_type@bldg1': 'building' }))

    expect(plan.result).toMatchObject({ outcome: 'refused', reason: 'exists', buildingId: 'bldg2' })
  })

  it('is refused past the most buildings a project holds', () => {
    const full = Array.from({ length: MAX_INTAKE_BUILDINGS - 1 }, (_, index) => propose(`Haus ${index}`).proposals[0])

    expect(propose('Haus Z', [], full).result).toMatchObject({ outcome: 'refused', reason: 'too-many' })
  })
})

describe('a value held for a proposed building', () => {
  const value = (key: string, recorded: ProjectPrimitiveValue): RecordValue => ({
    key,
    value: recorded,
    evidence: { fileName: FILE, page: 1, quote: 'Haus B – Hofhaus' },
  })
  const screen = { definition, readableFiles: new Set([FILE]) }

  it('is keyed per Bauwerk without its id, and a key given with one is read without it', () => {
    expect(buildingRelativeKey('escape_level_m@bldg1')).toBe('escape_level_m')
    expect(buildingRelativeKey('dwelling_units@bldg2@residential')).toBe('dwelling_units@residential')
    expect(proposalValueRefusal(value('escape_level_m', 7), screen)).toBeNull()
    expect(proposalValueRefusal(value('escape_level_m@bldg1', 7), screen)).toBeNull()
  })

  it('is refused for a project key, the name, the derived class, a value outside the vocabulary and an unreadable file', () => {
    expect(proposalValueRefusal(value('federal_state', 'vienna'), screen)).toBe('unknown-key')
    expect(proposalValueRefusal(value('building_name', 'Haus B'), screen)).toBe('unknown-key')
    expect(proposalValueRefusal(value('building_class', 3), screen)).toBe('unknown-key')
    expect(proposalValueRefusal(value('building_type', 'hochhaus'), screen)).toBe('vocabulary')
    expect(proposalValueRefusal(value('escape_level_m', 7), { definition, readableFiles: new Set<string>() })).toBe(
      'unreadable-file'
    )
  })
})

describe('confirming a proposed building', () => {
  const proposal = (name: string, values: readonly ScreenedProposalValue[]) => propose(name, values).proposals[0]

  it('names the project’s one building by default, then adds the next, each with its values as suggestions', () => {
    const turm = confirm(emptyProjectProfile(), proposal('Haus A – Turm', TURM_VALUES))
    expect(turm.buildingId).toBe('bldg1')
    expect(buildingsOf(turm.profile, definition)).toEqual([{ id: 'bldg1', name: 'Haus A – Turm' }])

    const hof = confirm(turm.profile, proposal('Haus B – Hofhaus', [held('building_type', 'building'), held('escape_level_m', 7)]))
    expect(hof.buildingId).toBe('bldg2')
    expect(buildingsOf(hof.profile, definition)).toEqual([
      { id: 'bldg1', name: 'Haus A – Turm' },
      { id: 'bldg2', name: 'Haus B – Hofhaus' },
    ])
    expect(hof.profile.assumptions['escape_level_m@bldg1']).toMatchObject({ value: 25, source: 'agent_suggested' })
    expect(hof.profile.assumptions['escape_level_m@bldg2']).toMatchObject({
      value: 7,
      status: 'unconfirmed',
      source: 'agent_suggested',
      readingId: READING,
      evidence: [evidence('Haus B – Hofhaus')],
    })
    expect(hof.profile.facts['escape_level_m@bldg2']).toBeUndefined()
    expect(hof.changedKeys).toEqual(expect.arrayContaining(['building_name@bldg2', 'building_type@bldg2', 'escape_level_m@bldg2']))
  })

  it('adds a building beside one the profile already describes, never writing over it', () => {
    const before = profileWith({ 'building_type@bldg1': 'building', 'escape_level_m@bldg1': 3 })
    const planned = confirm(before, proposal('Haus B – Hofhaus', [held('escape_level_m', 7)]))

    expect(planned.buildingId).toBe('bldg2')
    expect(planned.profile.facts['escape_level_m@bldg1']?.value).toBe(3)
    expect(planned.profile.assumptions['escape_level_m@bldg2']?.value).toBe(7)
  })

  it('attaches the values to a building a person added in that name meanwhile, adding no twin', () => {
    const before = profileWith({ 'building_type@bldg1': 'building', 'building_name@bldg2': 'Haus B – Hofhaus' })
    const planned = confirm(before, proposal('Haus B – Hofhaus', [held('escape_level_m', 7)]))

    expect(planned.buildingId).toBe('bldg2')
    expect(buildingsOf(planned.profile, definition)).toHaveLength(2)
    expect(planned.profile.assumptions['escape_level_m@bldg2']?.value).toBe(7)
  })

  it('leaves out a value the person dismissed on the building it lands on, and says so', () => {
    const dismissed = [{ key: 'escape_level_m@bldg1', value: 25 }]
    const planned = confirm(emptyProjectProfile(), proposal('Haus A – Turm', TURM_VALUES), { ...confirmation, dismissed })

    expect(planned.buildingId).toBe('bldg1')
    expect(planned.profile.assumptions['escape_level_m@bldg1']).toBeUndefined()
    expect(planned.profile.assumptions['storeys_above_ground@bldg1']?.value).toBe(9)
    expect(planned.results).toContainEqual({ key: 'escape_level_m@bldg1', outcome: 'refused', reason: 'dismissed' })
    expect(planned.changedKeys).not.toContain('escape_level_m@bldg1')
  })

  it('leaves out a value whose file is no longer readable when the person confirms', () => {
    const planned = confirm(emptyProjectProfile(), proposal('Haus B – Hofhaus', [held('escape_level_m', 7)]), {
      ...confirmation,
      readableFiles: new Set<string>(),
    })

    expect(buildingsOf(planned.profile, definition)).toEqual([{ id: 'bldg1', name: 'Haus B – Hofhaus' }])
    expect(planned.profile.assumptions['escape_level_m@bldg1']).toBeUndefined()
    expect(planned.results).toEqual([{ key: 'escape_level_m@bldg1', outcome: 'refused', reason: 'unreadable-file' }])
  })
})
