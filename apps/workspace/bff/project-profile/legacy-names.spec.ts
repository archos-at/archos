/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import names from './legacy-names.json'
import { BUILDING_ID_PREFIX } from './intake-building-keys'
import {
  LEGACY_PROFILE_KEYS,
  LEGACY_PROFILE_TOKENS,
  normalizeProfileKey,
  normalizeProfilePatchOperation,
  normalizeProfilePatchPath,
  normalizeProfileValue,
} from './legacy-names'

describe('the legacy name tables', () => {
  it('map every old name to one new name, and no new name is an old one', () => {
    const olds = Object.keys(LEGACY_PROFILE_KEYS)
    const news = Object.values(LEGACY_PROFILE_KEYS)
    expect(new Set(news).size).toBe(news.length)
    expect(news.filter((name) => olds.includes(name))).toEqual([])
    for (const table of Object.values(LEGACY_PROFILE_TOKENS)) {
      const tokens = Object.values(table)
      expect(new Set(tokens).size).toBe(tokens.length)
      expect(tokens.filter((token) => token in table)).toEqual([])
    }
  })

  it('name only new keys in the token table', () => {
    const news = new Set(Object.values(LEGACY_PROFILE_KEYS))
    for (const key of Object.keys(LEGACY_PROFILE_TOKENS)) expect(news.has(key)).toBe(true)
  })

  it('agree with the building id the definition mints', () => {
    expect(names.building).toEqual({ legacyPrefix: 'bw', prefix: BUILDING_ID_PREFIX })
  })
})

describe('normalizeProfileKey', () => {
  it('renames the base, the building and the zone', () => {
    expect(normalizeProfileKey('bundesland')).toBe('federal_state')
    expect(normalizeProfileKey('geschosse_oberirdisch@bw12')).toBe('storeys_above_ground@bldg12')
    expect(normalizeProfileKey('wohneinheiten@bw1@wohnen')).toBe('dwelling_units@bldg1@residential')
    expect(normalizeProfileKey('gebaeudeklasse@bw2')).toBe('building_class@bldg2')
    expect(normalizeProfileKey('bauwerk_name@bw1')).toBe('building_name@bldg1')
  })

  it('leaves a new or unknown key alone, and is idempotent', () => {
    for (const key of ['federal_state', 'project_name', 'country', 'agent_invented', 'building_class@bldg3@office']) {
      expect(normalizeProfileKey(key)).toBe(key)
    }
    expect(normalizeProfileKey(normalizeProfileKey('nutzungen@bw1'))).toBe('uses@bldg1')
  })
})

describe('normalizeProfileValue', () => {
  it('maps a token by its key, new or old', () => {
    expect(normalizeProfileValue('bundesland', 'wien')).toBe('vienna')
    expect(normalizeProfileValue('federal_state', 'wien')).toBe('vienna')
    expect(normalizeProfileValue('nutzungen@bw1', ['wohnen', 'buero'])).toEqual(['residential', 'office'])
    expect(normalizeProfileValue('erschliessung', 'ja')).toBe('yes')
  })

  it('keeps an identical word where the key does not map it', () => {
    expect(normalizeProfileValue('bebauungsplan', 'ja')).toBe('ja')
    expect(normalizeProfileValue('federal_state', 'salzburg')).toBe('salzburg')
    expect(normalizeProfileValue('federal_state', 7)).toBe(7)
  })
})

describe('profile patches', () => {
  it('renames a path, with or without /value and with the encoded @ suffix', () => {
    expect(normalizeProfilePatchPath('/facts/bundesland')).toBe('/facts/federal_state')
    expect(normalizeProfilePatchPath('/facts/bundesland/value')).toBe('/facts/federal_state/value')
    expect(normalizeProfilePatchPath('/assumptions/fluchtniveau_m@bw1')).toBe('/assumptions/escape_level_m@bldg1')
    expect(normalizeProfilePatchPath('/unknowns/-')).toBe('/unknowns/-')
    expect(normalizeProfilePatchPath('/facts/federal_state')).toBe('/facts/federal_state')
  })

  it('renames the token of a bare value, of an envelope and the key an unknowns append names', () => {
    expect(normalizeProfilePatchOperation({ op: 'add', path: '/facts/bundesland', value: 'wien' })).toEqual({
      op: 'add',
      path: '/facts/federal_state',
      value: 'vienna',
    })
    expect(
      normalizeProfilePatchOperation({ op: 'add', path: '/facts/bundesland', value: { value: 'tirol', confidence: 'confirmed' } })
    ).toEqual({ op: 'add', path: '/facts/federal_state', value: { value: 'tyrol', confidence: 'confirmed' } })
    expect(normalizeProfilePatchOperation({ op: 'add', path: '/unknowns/-', value: 'bgf_oberirdisch@bw1' })).toEqual({
      op: 'add',
      path: '/unknowns/-',
      value: 'gfa_above_ground@bldg1',
    })
    const current = { op: 'add', path: '/facts/federal_state', value: 'vienna' }
    expect(normalizeProfilePatchOperation(current)).toBe(current)
  })
})
