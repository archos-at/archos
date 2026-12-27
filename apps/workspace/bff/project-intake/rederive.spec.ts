// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 *
 * The one-time derivation after a release (`rederive.ts`): the site the knowledge context places a project by
 * is recorded, a class is derived from the released records, and nothing is written where nothing moves or law
 * is withheld.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProjectProfile } from '@/lib/project-profile/patch-engine'
import { isOfficeDefault } from '@/lib/project-profile/site'
import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'
import { AT_SETUP_RECORDS } from './at-setup.fixtures'
import type { DismissedValue } from './types'

const state = { profile: emptyProjectProfile() as ProjectProfile, version: 1 }
const writes: ProjectProfile[] = []
let withheld = false
let dismissed: DismissedValue[] = []

/** As `jsonb` hands a value back: the keys of an object by length, then by letter. */
function asStored<T>(value: T): T {
  if (Array.isArray(value)) return value.map(asStored) as T
  if (typeof value !== 'object' || value === null) return value
  const entries = Object.entries(value).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
  return Object.fromEntries(entries.map(([key, entry]) => [key, asStored(entry)])) as T
}

vi.mock('@/lib/projects/repository', () => ({
  findProjectProfileInOrg: async () => ({ profile: state.profile, profileVersion: state.version }),
  listProjectFactsPage: async (afterId: string | null) =>
    afterId
      ? []
      : [
          { id: 'p-open', organizationId: 'org-1', status: 'active' },
          { id: 'p-closed', organizationId: 'org-1', status: 'closed' },
        ],
}))
vi.mock('@/lib/project-profile/profile-service', () => ({
  seedProjectProfile: async (_project: unknown, profile: ProjectProfile) => {
    writes.push(profile)
    state.profile = asStored(profile)
    state.version += 1
    return { profile }
  },
}))
vi.mock('./classification', () => ({ lawWithheldAt: async () => withheld }))
vi.mock('./repository', () => ({ findProjectIntake: async () => ({ dismissed }) }))
vi.mock('./setup-records', () => ({ readSetupRecords: async () => AT_SETUP_RECORDS }))

const { rederiveBuildingClasses, withPlacementRecorded } = await import('./rederive')

const NOW = new Date('2026-11-14T09:00:00.000Z')
const office = { records: AT_SETUP_RECORDS }

function unplacedBlock(): ProjectProfile {
  const profile = emptyProjectProfile()
  const building: Record<string, ProjectPrimitiveValue> = {
    building_type: 'building',
    building_position: 'freestanding',
    access_three_sides: true,
    storeys_above_ground: 3,
    escape_level_m: 7,
    gfa_above_ground: 800,
    use_units: 3,
    units_over_400: false,
    uses: ['residential'],
  }
  for (const [key, value] of Object.entries(building))
    profile.facts[`${key}@bldg1`] = { value, confidence: 'confirmed', source: 'onboarding', updatedAt: '' }
  return profile
}

describe('the site a re-derivation records', () => {
  it('writes no place into a profile with no place recorded', () => {
    const empty = emptyProjectProfile()
    expect(withPlacementRecorded(empty, office, NOW)).toBe(empty)
  })

  it('writes the Land the address names over the onboarding default, with its derivation', () => {
    const profile = emptyProjectProfile()
    profile.assumptions.site_address = { value: 'Herrengasse 16, 8010 Graz', status: 'unconfirmed', reason: 'r', source: 'onboarding_default', updatedAt: '', evidence: [{ kind: 'person', userId: 'u1', at: '' }] }
    profile.assumptions.federal_state = { value: 'vienna', status: 'unconfirmed', reason: 'default', source: 'onboarding_default', updatedAt: '' }
    const placed = withPlacementRecorded(profile, office, NOW)
    expect(placed.assumptions.federal_state?.value).toBe('styria')
    expect(isOfficeDefault(placed.assumptions.federal_state)).toBe(false)
  })

  it('leaves a recorded Land, and the onboarding default with no address, as they are', () => {
    const recorded = emptyProjectProfile()
    recorded.facts.federal_state = { value: 'tyrol', confidence: 'confirmed', source: 'onboarding', updatedAt: '' }
    expect(withPlacementRecorded(recorded, office, NOW)).toBe(recorded)
    const defaulted = emptyProjectProfile()
    defaulted.assumptions.federal_state = { value: 'vienna', status: 'unconfirmed', reason: 'default', source: 'onboarding_default', updatedAt: '' }
    expect(withPlacementRecorded(defaulted, office, NOW)).toBe(defaulted)
  })
})

describe('a run over every project', () => {
  beforeEach(() => {
    state.profile = unplacedBlock()
    state.version = 1
    writes.length = 0
    withheld = false
    dismissed = []
  })

  it('leaves a profile with no place unwritten, derives the class of a placed one, skips a closed project, and writes nothing the second time', async () => {
    expect(await rederiveBuildingClasses({ now: () => NOW })).toEqual({ projects: 2, written: 0, unchanged: 2, failed: 0, complete: true })
    expect(state.profile.assumptions.federal_state).toBeUndefined()
    state.profile.facts.federal_state = { value: 'vienna', confidence: 'confirmed', source: 'onboarding', updatedAt: '' }
    const first = await rederiveBuildingClasses({ now: () => NOW })
    expect(first).toEqual({ projects: 2, written: 1, unchanged: 1, failed: 0, complete: true })
    expect(state.profile.assumptions['building_class@bldg1']?.value).toBeDefined()
    const second = await rederiveBuildingClasses({ now: () => NOW })
    expect(second).toEqual({ projects: 2, written: 0, unchanged: 2, failed: 0, complete: true })
    expect(state.version).toBe(2)
  })

  it('writes a class that contradicts the confirmed one once, not on every run', async () => {
    state.profile.facts.federal_state = { value: 'vienna', confidence: 'confirmed', source: 'onboarding', updatedAt: '' }
    state.profile.facts['building_class@bldg1'] = { value: 5, confidence: 'confirmed', source: 'user_confirmed', updatedAt: '' }
    expect((await rederiveBuildingClasses({ now: () => NOW })).written).toBe(1)
    expect(state.profile.facts['building_class@bldg1'].alternatives).toHaveLength(1)
    expect((await rederiveBuildingClasses({ now: () => new Date('2026-11-15T09:00:00.000Z') })).written).toBe(0)
  })

  it('leaves out a class the project’s setup dismissed', async () => {
    state.profile.facts.federal_state = { value: 'vienna', confidence: 'confirmed', source: 'onboarding', updatedAt: '' }
    dismissed = [{ key: 'building_class@bldg1', value: 2 }]
    expect((await rederiveBuildingClasses({ now: () => NOW })).written).toBe(0)
  })

  it('changes nothing while law is withheld, as before a country is released', async () => {
    withheld = true
    const result = await rederiveBuildingClasses({ now: () => NOW })
    expect(result.written).toBe(0)
    expect(writes).toEqual([])
  })

  it('stops at its deadline and says it is not complete', async () => {
    expect(await rederiveBuildingClasses({ deadlineMs: 0 })).toMatchObject({ projects: 0, complete: false })
  })
})
