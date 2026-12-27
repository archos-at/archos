// @vitest-environment node
// @disk-inputs: ../../configs/knowledge-packs/at-setup.json
import { describe, expect, it } from 'vitest'
import { AT_SUBDIVISIONS } from '@/lib/project-intake/at-setup.fixtures'
import { siteLeaves, sitePlacement } from './site'

const entry = (value: string) => ({ value })

describe('the site leaves of a profile, with the Länder the released records list', () => {
  it('places a project in the Land a record lists for its token, then in the country', () => {
    expect(siteLeaves({ facts: { federal_state: entry('styria') } }, AT_SUBDIVISIONS)).toEqual([{ territoryId: 'AT-6', certainty: 'verified', basis: 'project' }])
    expect(siteLeaves({ assumptions: { federal_state: entry('vienna') } }, AT_SUBDIVISIONS)).toEqual([{ territoryId: 'AT-9', certainty: 'unverified', basis: 'project' }])
    expect(siteLeaves({ facts: { country: entry('de') } }, AT_SUBDIVISIONS)).toEqual([{ territoryId: 'DE', certainty: 'verified', basis: 'project' }])
  })

  it('places a Land token no published record lists nowhere, rather than in Austria', () => {
    expect(siteLeaves({ facts: { federal_state: entry('styria') } }, {})).toEqual([])
    expect(siteLeaves({ facts: { federal_state: entry('styria'), country: entry('at') } }, {})).toEqual([{ territoryId: 'AT', certainty: 'verified', basis: 'project' }])
  })

  it('prefers the register’s municipality to the stated Land', () => {
    expect(siteLeaves({ facts: { site_territory: entry('AT:gkz:60101'), federal_state: entry('vienna') } }, AT_SUBDIVISIONS)).toEqual([
      { territoryId: 'AT:gkz:60101', certainty: 'verified', basis: 'project' },
    ])
  })
})

describe('what the project records places it, and nothing else does (sitePlacement)', () => {
  const at = (value: string, extra: Record<string, unknown> = {}) => ({ value, ...extra })
  const officeDefault = at('vienna', { source: 'onboarding_default' })
  const postalLand = at('tyrol', { source: 'onboarding_default', evidence: [{ kind: 'derivation', rule: 'postal_code' }] })
  const place = (profile: Parameters<typeof sitePlacement>[0]) => sitePlacement(profile, AT_SUBDIVISIONS)

  it('1. a confirmed fact, over every assumption, the only verified step', () => {
    expect(place({ facts: { federal_state: at('styria') }, assumptions: { federal_state: postalLand } })).toEqual({ step: 'fact', territoryId: 'AT-6' })
    expect(siteLeaves({ facts: { federal_state: at('styria') } }, AT_SUBDIVISIONS)[0]?.certainty).toBe('verified')
  })

  it('2. a recorded assumption: the postal-code Land, or a typed address’s country', () => {
    expect(place({ assumptions: { federal_state: postalLand, site_address: at('Herrengasse 16, 8010 Graz') } })).toEqual({ step: 'assumption', territoryId: 'AT-7' })
    expect(place({ assumptions: { country: at('de', { source: 'onboarding_default', evidence: [{ kind: 'person' }] }) } })).toEqual({ step: 'assumption', territoryId: 'DE' })
  })

  it('3. the Land the stored address names', () => {
    const profile = { facts: { site_address: at('Herrengasse 16, 8010 Graz') }, assumptions: { federal_state: officeDefault } }
    expect(place(profile)).toEqual({ step: 'address', territoryId: 'AT-6', token: 'styria' })
    expect(siteLeaves(profile, AT_SUBDIVISIONS)).toEqual([{ territoryId: 'AT-6', certainty: 'unverified', basis: 'project' }])
  })

  it('places no project in the office’s own place: a stored office default, an empty profile or no project is no site', () => {
    expect(place({ assumptions: { federal_state: officeDefault } })).toBeNull()
    expect(place({ assumptions: { federal_state: officeDefault, site_address: at('Somewhere without a code') } })).toBeNull()
    expect(place({})).toBeNull()
    expect(place(null)).toBeNull()
    expect(place({ assumptions: { site_address: at('Somewhere without a code') } })).toBeNull()
    expect(place({ facts: { site_address: at('Marienplatz 1, 80331 München, Deutschland') } })).toBeNull()
    expect(place({ facts: { federal_state: at('outside_austria') } })).toBeNull()
    expect(siteLeaves({}, AT_SUBDIVISIONS)).toEqual([])
  })
})
