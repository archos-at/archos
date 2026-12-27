// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { projectIntakeDefinitionV1 as definition } from '@/lib/project-profile/intake-definition'
import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'
import { AT_SETUP_RECORDS as records } from './at-setup.fixtures'
import { planDecisions } from './decisions'
import { buildingClassKey } from './derivation-view'
import { planRecord, planRederive, planWithdraw, type ScreenedValue } from './record'
import { placedProfile } from './setup-countries.fixtures'
import type { DismissedValue } from './types'

const FIRST = '2026-11-10T09:00:00.000Z'
const LATER = '2026-11-11T09:00:00.000Z'
const CLASS = buildingClassKey('bldg1')

const CLASS_3 = { 'storeys_above_ground@bldg1': 3, 'escape_level_m@bldg1': 7 }
const CLASS_4 = { 'storeys_above_ground@bldg1': 4, 'escape_level_m@bldg1': 10 }

const block = (facts: Record<string, ProjectPrimitiveValue>): ProjectProfile =>
  placedProfile({
    country: 'at',
    federal_state: 'vienna',
    'building_type@bldg1': 'building',
    'building_position@bldg1': 'freestanding',
    'access_three_sides@bldg1': true,
    'gfa_above_ground@bldg1': 1500,
    'units_over_400@bldg1': false,
    'uses@bldg1': ['residential'],
    ...facts,
  })

const rederive = (profile: ProjectProfile, now = FIRST, dismissed: readonly DismissedValue[] = []) =>
  planRederive(profile, definition, { now, records, dismissed })

const withFacts = (profile: ProjectProfile, facts: Record<string, ProjectPrimitiveValue>): ProjectProfile => ({
  ...profile,
  facts: { ...profile.facts, ...placedProfile(facts).facts },
})

const alternativesOf = (profile: ProjectProfile) => (profile.facts[CLASS]?.alternatives ?? []).map((entry) => entry.value)

describe('a derived class beside a confirmed one', () => {
  const contradicted = () => rederive(block({ ...CLASS_4, [CLASS]: 3 })).profile

  it('is an alternative while the inputs say another class', () => {
    expect(alternativesOf(contradicted())).toEqual([4])
  })

  it('goes once the corrected inputs say the confirmed class', () => {
    const plan = rederive(withFacts(contradicted(), CLASS_3), LATER)
    expect(alternativesOf(plan.profile)).toEqual([])
    expect(plan.changedKeys).toEqual([CLASS])
  })

  it('goes once the inputs no longer say a class', () => {
    const facts = { ...contradicted().facts }
    delete facts['storeys_above_ground@bldg1']
    delete facts['escape_level_m@bldg1']
    expect(alternativesOf(rederive({ ...contradicted(), facts }, LATER).profile)).toEqual([])
  })

  it('leaves what a document stated', () => {
    const profile = contradicted()
    const stated = { value: 5, evidence: [{ kind: 'document' as const, fileName: 'Bescheid.pdf', page: 1, quote: 'GK 5' }], recordedAt: FIRST }
    profile.facts[CLASS] = { ...profile.facts[CLASS], alternatives: [stated, ...(profile.facts[CLASS].alternatives ?? [])] }
    expect(alternativesOf(rederive(withFacts(profile, CLASS_3), LATER).profile)).toEqual([5])
  })

  it('is not written again by the next run', () => {
    const profile = contradicted()
    const plan = rederive(profile, LATER)
    expect(plan.changedKeys).toEqual([])
    expect(plan.profile).toBe(profile)
  })
})

describe('a derived class a person decided against', () => {
  const evidence = { kind: 'document' as const, fileName: 'Schnitt.pdf', page: 1, quote: '3 Geschosse' }
  const read: ScreenedValue = { key: 'storeys_above_ground@bldg1', value: 3, evidence, reason: 'gelesen' }
  const person = { userId: 'user-1', now: FIRST, definition, records }

  it('is not suggested again by a re-derivation or a reading', () => {
    const suggested = rederive(block(CLASS_3)).profile
    expect(suggested.assumptions[CLASS]?.value).toBe(3)
    const { profile, dismissed } = planDecisions(suggested, [{ key: CLASS, action: 'dismiss' }], person)

    expect(rederive(profile, LATER, dismissed).changedKeys).toEqual([])
    const context = { now: LATER, readingId: 'job-1', records }
    const recorded = planRecord(profile, definition, [{ key: read.key, screened: read, refusal: null }], {
      ...context,
      needs: { mode: 'active', dismissed, records },
    })
    expect(recorded.profile.assumptions[CLASS]).toBeUndefined()

    const suggestion = { value: 4, status: 'unconfirmed' as const, reason: 'gelesen', source: 'agent_suggested' as const, updatedAt: FIRST, readingId: 'job-1' }
    const guessed = { ...profile, assumptions: { 'use_units@bldg1': suggestion } }
    expect(planWithdraw(guessed, definition, ['use_units@bldg1'], { ...context, dismissed }).profile.assumptions).toEqual({})
  })

  it('makes room for another class the inputs say later', () => {
    const dismissed = [{ key: CLASS, value: 3 }]
    const raised = rederive(block(CLASS_4), FIRST, dismissed).profile
    expect(raised.assumptions[CLASS]?.value).toBe(4)
    expect(rederive(withFacts(raised, CLASS_3), LATER, dismissed).profile.assumptions[CLASS]).toBeUndefined()
  })

  it('does not contradict the confirmed class again after the person kept it', () => {
    const contradicted = rederive(block({ ...CLASS_4, [CLASS]: 3 })).profile
    const kept = planDecisions(contradicted, [{ key: CLASS, action: 'confirm' }], person)
    expect(kept.dismissed).toEqual([{ key: CLASS, value: 4 }])
    expect(rederive(kept.profile, LATER, kept.dismissed).changedKeys).toEqual([])
  })
})
