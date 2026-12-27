// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 *
 * The Steckbrief's class card names a raised Gebäudeklasse (KAN-80): the
 * existing building's class beside the planned one, and the measured values
 * that crossed a threshold of the classification table.
 */

import { describe, expect, it } from 'vitest'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import type { ProjectPrimitiveValue } from '@/lib/project-profile/types'
import { deriveAll } from './derivation-view'
import { THREE_COUNTRIES, placedProfile } from './setup-countries.fixtures'

const VIENNA_EXISTING = {
  country: 'at',
  federal_state: 'vienna',
  'building_type@bldg1': 'building',
  'construction_status@bldg1': 'existing',
  'building_position@bldg1': 'attached',
  'access_three_sides@bldg1': false,
  'gfa_above_ground@bldg1': 1500,
  'use_units@bldg1': 12,
  'units_over_400@bldg1': false,
  'uses@bldg1': ['residential'],
  'existing_storeys_above_ground@bldg1': 3,
  'existing_escape_level_m@bldg1': 6.4,
  'existing_gfa_above_ground@bldg1': 900,
}

const derived = (facts: Record<string, ProjectPrimitiveValue>) =>
  deriveAll(placedProfile(facts), projectIntakeDefinitionV1, { records: THREE_COUNTRIES })[0]

describe('the class shift on the derivation', () => {
  it('a rooftop extension lifts GK 3 to GK 4, past the 3 storeys and 7 m of GK 3', () => {
    const derivation = derived({ ...VIENNA_EXISTING, 'storeys_above_ground@bldg1': 4, 'escape_level_m@bldg1': 9.2 })
    expect(derivation?.value).toBe(4)
    expect(derivation?.shift).toEqual({
      existing: { value: 3, highRise: false },
      crossed: [
        { key: 'storeys_above_ground@bldg1', existing: 3, planned: 4, limit: 3 },
        { key: 'escape_level_m@bldg1', existing: 6.4, planned: 9.2, limit: 7 },
      ],
    })
  })

  it('names the threshold the planned row enters: GK 5 to high-rise past 22 m', () => {
    const derivation = derived({
      ...VIENNA_EXISTING,
      'existing_storeys_above_ground@bldg1': 6,
      'existing_escape_level_m@bldg1': 20,
      'storeys_above_ground@bldg1': 8,
      'escape_level_m@bldg1': 23,
    })
    expect(derivation?.highRise).toBe(true)
    expect(derivation?.shift).toEqual({
      existing: { value: 5, highRise: false },
      crossed: [{ key: 'escape_level_m@bldg1', existing: 20, planned: 23, limit: 22 }],
    })
  })

  it('carries no shift when the class stays, the existing class is unknown, or the building is new', () => {
    expect(derived({ ...VIENNA_EXISTING, 'storeys_above_ground@bldg1': 3, 'escape_level_m@bldg1': 6.9 })).not.toHaveProperty('shift')
    const unknown = { ...VIENNA_EXISTING, 'storeys_above_ground@bldg1': 4, 'escape_level_m@bldg1': 9.2 } as Record<string, ProjectPrimitiveValue>
    delete unknown['existing_escape_level_m@bldg1']
    expect(derived(unknown)).not.toHaveProperty('shift')
    expect(
      derived({ ...VIENNA_EXISTING, 'construction_status@bldg1': 'new_build', 'storeys_above_ground@bldg1': 4, 'escape_level_m@bldg1': 9.2 })
    ).not.toHaveProperty('shift')
  })

  it('carries no shift when the project lowers the class', () => {
    expect(
      derived({
        ...VIENNA_EXISTING,
        'existing_storeys_above_ground@bldg1': 4,
        'existing_escape_level_m@bldg1': 9.2,
        'storeys_above_ground@bldg1': 3,
        'escape_level_m@bldg1': 6.4,
      })
    ).not.toHaveProperty('shift')
  })
})
