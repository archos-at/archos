// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { modeKeyFor } from '@/lib/project-profile/intake-building-keys'
import { projectIntakeDefinitionV1 as definition } from '@/lib/project-profile/intake-definition'
import { answersFromProfile } from '@/lib/project-profile/intake-profile'
import { emptyProjectProfile } from '@/lib/project-profile/patch-engine'
import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'
import { AT_SETUP_RECORDS } from './at-setup.fixtures'
import { BUILDING_REFUSALS, buildingsOf, planBuildingOperation, type BuildingContext, type BuildingPlan } from './buildings'
import { computeNeeds, type ComputeNeedsOptions } from './needs'
import { patchForKeys } from './profile-edits'
import { planRecord, type ScreenedValue } from './record'
import { type BuildingOperation } from './types'

const NOW = '2026-11-22T08:00:00.000Z'
const context: BuildingContext = { userId: 'user_1', now: NOW, dismissed: [] }
const needsOptions: ComputeNeedsOptions = { mode: 'active', dismissed: [], records: AT_SETUP_RECORDS }

function profileWith(
  facts: Record<string, ProjectPrimitiveValue>,
  suggestions: Record<string, ProjectPrimitiveValue> = {},
  unknowns: string[] = []
): ProjectProfile {
  const profile = emptyProjectProfile()
  profile.facts.country = { value: 'at', confidence: 'confirmed', source: 'onboarding', updatedAt: NOW }
  for (const [key, value] of Object.entries(facts)) {
    profile.facts[key] = { value, confidence: 'confirmed', source: 'onboarding', updatedAt: NOW }
  }
  for (const [key, value] of Object.entries(suggestions)) {
    profile.assumptions[key] = { value, status: 'unconfirmed', reason: 'gelesen', source: 'agent_suggested', updatedAt: NOW }
  }
  profile.unknowns.push(...unknowns)
  return profile
}

type Planned = Extract<BuildingPlan, { ok: true }>

function plan(profile: ProjectProfile, operation: BuildingOperation, given: BuildingContext = context): Planned {
  const planned = planBuildingOperation(profile, definition, operation, given)
  if (!planned.ok) throw new Error(`refused: ${planned.refusal}`)
  return planned
}

const refusal = (profile: ProjectProfile, operation: BuildingOperation): string | null => {
  const planned = planBuildingOperation(profile, definition, operation, context)
  return planned.ok ? null : planned.refusal
}

const twoBuildings = () =>
  plan(profileWith({ 'building_type@bldg1': 'building', 'escape_level_m@bldg1': 28 }), { action: 'add', name: 'Haus B' }).profile

describe('adding a building', () => {
  it('writes its name as a confirmed fact under the next free id, with the person as evidence', () => {
    const planned = plan(profileWith({ 'building_type@bldg1': 'building' }), { action: 'add', name: 'Haus B' })

    expect(planned.buildingId).toBe('bldg2')
    expect(planned.profile.facts['building_name@bldg2']).toMatchObject({
      value: 'Haus B',
      confidence: 'confirmed',
      source: 'user_confirmed',
      evidence: [{ kind: 'person', userId: 'user_1', at: NOW }],
    })
    expect(buildingsOf(planned.profile, definition).map((building) => building.name)).toEqual(['Bauwerk 1', 'Haus B'])
  })

  it('keeps the building a profile describes only by default: an empty project has two buildings after one add', () => {
    const planned = plan(emptyProjectProfile(), { action: 'add' })

    expect(buildingsOf(planned.profile, definition)).toEqual([
      { id: 'bldg1', name: 'Bauwerk 1' },
      { id: 'bldg2', name: 'Bauwerk 2' },
    ])
    expect(planned.changedKeys).toEqual(['building_name@bldg1', 'building_name@bldg2'])
  })

  it('never hands out the id of a building whose values a person dismissed', () => {
    const dismissed = [{ key: 'escape_level_m@bldg3', value: 12 }]
    const planned = plan(twoBuildings(), { action: 'add' }, { ...context, dismissed })

    expect(planned.buildingId).toBe('bldg4')
  })

  it('names a building without a name by a number no other building carries', () => {
    const renamed = plan(twoBuildings(), { action: 'rename', buildingId: 'bldg1', name: 'Bauwerk 3' }).profile
    const planned = plan(renamed, { action: 'add' })

    expect(planned.profile.facts[`building_name@${planned.buildingId}`]?.value).toBe('Bauwerk 4')
  })

  it('makes the reading’s needs list the new building’s questions', () => {
    const before = profileWith({ 'building_type@bldg1': 'building' })
    const needsOf = (profile: ProjectProfile) =>
      computeNeeds(profile, definition, needsOptions).filter((need) => need.buildingId === 'bldg2')

    expect(needsOf(before)).toEqual([])
    const after = plan(before, { action: 'add', name: 'Haus B' }).profile
    expect(needsOf(after).map((need) => need.key)).toContain('building_type@bldg2')
  })

  it('makes a finding on the new building recordable, where it was refused as an unknown key before', () => {
    const found: ScreenedValue = {
      key: 'building_type@bldg2',
      value: 'building',
      evidence: { kind: 'document', fileName: 'Lageplan.pdf', page: 1, quote: 'Haus B, Wohngebäude' },
      reason: 'Lageplan.pdf, S. 1',
    }
    const record = (profile: ProjectProfile) =>
      planRecord(profile, definition, [{ key: found.key, screened: found, refusal: null }], {
        now: NOW,
        readingId: 'intake-job-1',
        needs: needsOptions,
        records: AT_SETUP_RECORDS,
      })
    const before = profileWith({ 'building_type@bldg1': 'building' })

    expect(record(before).results).toEqual([{ key: found.key, outcome: 'refused', reason: 'unknown-key' }])
    const recorded = record(plan(before, { action: 'add', name: 'Haus B' }).profile)
    expect(recorded.results).toEqual([{ key: found.key, outcome: 'suggested' }])
    expect(recorded.profile.assumptions[found.key]?.value).toBe('building')
  })
})

describe('adding a building to a profile that keeps the Bestand without a building id', () => {
  const legacy = () => {
    const profile = profileWith(
      { existing_year_built: 1962, heritage_protection: false, major_renovation: true, work_type: ['extension'] },
      {},
      ['structural_intervention']
    )
    profile.facts.existing_year_built = {
      ...profile.facts.existing_year_built,
      evidence: [{ kind: 'document', fileName: 'Energieausweis.pdf', page: 2, quote: 'Baujahr 1962' }],
    }
    return profile
  }
  const bestandOf = (profile: ProjectProfile) => {
    const { answers } = answersFromProfile(profile, definition)
    return {
      C2: answers['C2@bldg1'],
      CB1: answers['CB1@bldg1'],
      CB1_mode: answers[modeKeyFor('CB1@bldg1')],
      CB3: answers['CB3@bldg1'],
      CB4: answers['CB4@bldg1'],
      CB5: answers['CB5@bldg1'],
      CB6: answers['CB6@bldg1'],
    }
  }

  it('keeps Bauwerk 1’s Bestand answers once a second Bauwerk exists', () => {
    const before = legacy()
    const after = plan(before, { action: 'add', name: 'Haus B' }).profile

    expect(bestandOf(after)).toEqual(bestandOf(before))
    expect(bestandOf(after)).toEqual({
      C2: 'existing',
      CB1: 1962,
      CB1_mode: 'value',
      CB3: 'no',
      CB4: ['extension'],
      CB5: 'open',
      CB6: 'yes',
    })
  })

  it('moves the Bestand keys onto bldg1 with their provenance, and leaves no bare key behind', () => {
    const before = legacy()
    const planned = plan(before, { action: 'add', name: 'Haus B' })
    const after = planned.profile

    expect(after.facts['existing_year_built@bldg1']).toEqual(before.facts.existing_year_built)
    expect(after.unknowns).toContain('structural_intervention@bldg1')
    const bare = ['existing_year_built', 'heritage_protection', 'structural_intervention', 'major_renovation']
    expect(bare.filter((key) => key in after.facts || key in after.assumptions || after.unknowns.includes(key))).toEqual([])

    const operations = patchForKeys(before, after, planned.changedKeys)
    expect(operations).toContainEqual({ op: 'remove', path: '/facts/existing_year_built' })
    expect(operations.map((operation) => operation.path)).toEqual(
      expect.arrayContaining(['/facts/existing_year_built@bldg1', '/facts/construction_status@bldg1', '/facts/existing_measures@bldg1'])
    )
  })

  it('keeps an estimated Baujahr an estimate', () => {
    const before = profileWith({}, { existing_year_built: 1962 })
    const after = plan(before, { action: 'add' }).profile

    expect(bestandOf(after)).toMatchObject({ C2: 'existing', CB1: 1962, CB1_mode: 'estimated' })
    expect(after.assumptions['existing_year_built@bldg1']).toEqual(before.assumptions.existing_year_built)
  })

  it('lets an answer already on bldg1 win over the bare key it shadowed', () => {
    const before = profileWith({ existing_year_built: 1962, 'existing_year_built@bldg1': 1958 })
    const after = plan(before, { action: 'add' }).profile

    expect(bestandOf(after).CB1).toBe(1958)
    expect('existing_year_built' in after.facts).toBe(false)
  })
})

describe('renaming a building', () => {
  it('replaces the name fact and nothing else', () => {
    const before = twoBuildings()
    const planned = plan(before, { action: 'rename', buildingId: 'bldg2', name: 'Turm B' })

    expect(planned.changedKeys).toEqual(['building_name@bldg2'])
    expect(planned.profile.facts['building_name@bldg2']?.value).toBe('Turm B')
    expect(planned.profile.facts['escape_level_m@bldg1']).toBe(before.facts['escape_level_m@bldg1'])
  })

  it('names the one building a profile describes only by default', () => {
    const planned = plan(emptyProjectProfile(), { action: 'rename', buildingId: 'bldg1', name: 'Hoftrakt' })

    expect(buildingsOf(planned.profile, definition)).toEqual([{ id: 'bldg1', name: 'Hoftrakt' }])
  })

  it('refuses a building the profile does not describe', () => {
    expect(refusal(twoBuildings(), { action: 'rename', buildingId: 'bldg7', name: 'Turm' })).toBe(
      BUILDING_REFUSALS.unknownBuilding
    )
  })
})

describe('removing a building', () => {
  const full = () => {
    const profile = profileWith(
      { 'building_type@bldg1': 'building', 'building_type@bldg2': 'building', 'uses@bldg2': ['residential'] },
      { 'escape_level_m@bldg2': 31, 'building_class@bldg2': 5, 'storeys_above_ground@bldg1': 3 },
      ['gfa_above_ground@bldg2', 'gfa_above_ground@bldg1']
    )
    return plan(profile, { action: 'add', name: 'Haus C' }).profile
  }

  it('deletes every key of that building from facts, suggestions and unknowns, and leaves the others', () => {
    const before = full()
    const planned = plan(before, { action: 'remove', buildingId: 'bldg2' })
    const left = [
      ...Object.keys(planned.profile.facts),
      ...Object.keys(planned.profile.assumptions),
      ...planned.profile.unknowns,
    ]

    expect(left.filter((key) => key.includes('@bldg2'))).toEqual([])
    expect(left).toEqual(
      expect.arrayContaining(['country', 'building_type@bldg1', 'storeys_above_ground@bldg1', 'gfa_above_ground@bldg1', 'building_name@bldg3'])
    )
    expect(buildingsOf(planned.profile, definition).map((building) => building.id)).toEqual(['bldg1', 'bldg3'])
  })

  it('reaches the profile as remove operations for exactly those keys', () => {
    const before = full()
    const planned = plan(before, { action: 'remove', buildingId: 'bldg2' })
    const operations = patchForKeys(before, planned.profile, planned.changedKeys)

    expect(operations.filter((operation) => operation.op === 'remove').map((operation) => operation.path).sort()).toEqual([
      '/assumptions/building_class@bldg2',
      '/assumptions/escape_level_m@bldg2',
      '/facts/building_name@bldg2',
      '/facts/building_type@bldg2',
      '/facts/uses@bldg2',
    ])
    expect(operations.find((operation) => operation.path === '/unknowns')).toMatchObject({
      op: 'replace',
      value: ['gfa_above_ground@bldg1'],
    })
  })

  it('takes bldg1 without touching bldg10', () => {
    const before = profileWith({ 'building_type@bldg1': 'building', 'building_type@bldg10': 'building' })
    const planned = plan(before, { action: 'remove', buildingId: 'bldg1' })

    expect(Object.keys(planned.profile.facts)).toEqual(['country', 'building_type@bldg10'])
  })

  it('never removes the last building', () => {
    const one = profileWith({ 'building_type@bldg1': 'building' })

    expect(refusal(one, { action: 'remove', buildingId: 'bldg1' })).toBe(BUILDING_REFUSALS.lastBuilding)
    expect(refusal(emptyProjectProfile(), { action: 'remove', buildingId: 'bldg1' })).toBe(BUILDING_REFUSALS.lastBuilding)
  })
})
