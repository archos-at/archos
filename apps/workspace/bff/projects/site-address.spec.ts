// @vitest-environment node
import { describe, expect, test } from 'vitest'
import type { Project } from '@/lib/db/schema/projects'
import { projectCity, projectSiteAddress } from './site-address'

const LEGACY_ADDRESS_KEY = 'standort_adresse'

const withFacts = (facts: Record<string, unknown>): Pick<Project, 'profile'> => ({
  profile: {
    facts: Object.fromEntries(
      Object.entries(facts).map(([key, value]) => [
        key,
        { value, confidence: 'confirmed', source: 'onboarding', updatedAt: '2026-07-01T00:00:00Z' },
      ]),
    ) as Project['profile']['facts'],
    goals: {},
    unknowns: [],
    assumptions: {},
  },
})

describe('projectSiteAddress', () => {
  test('reads the profile fact site_address, trimmed', () => {
    expect(projectSiteAddress(withFacts({ site_address: '  Erdberger Lände 3, 1030 Wien ' }))).toBe(
      'Erdberger Lände 3, 1030 Wien',
    )
  })

  test('falls back to the key an older pod still writes (migration 0159)', () => {
    expect(projectSiteAddress(withFacts({ [LEGACY_ADDRESS_KEY]: 'Stiftsplatz 1, 3400 Klosterneuburg' }))).toBe(
      'Stiftsplatz 1, 3400 Klosterneuburg',
    )
  })

  test('prefers site_address when an old row holds both keys', () => {
    const facts = { site_address: 'Erdberger Lände 3, 1030 Wien', [LEGACY_ADDRESS_KEY]: 'Stiftsplatz 1, 3400 Klosterneuburg' }
    expect(projectSiteAddress(withFacts(facts))).toBe('Erdberger Lände 3, 1030 Wien')
  })

  test('reads an address typed at creation, kept as an assumption until confirmed', () => {
    const project = withFacts({})
    project.profile.assumptions = {
      site_address: {
        value: ' Hauptstraße 1, 80331 München ',
        status: 'unconfirmed',
        reason: 'typed',
        source: 'onboarding_default',
        updatedAt: '2026-07-01T00:00:00Z',
      },
    }
    expect(projectSiteAddress(project)).toBe('Hauptstraße 1, 80331 München')
  })

  test('is null when there is no address, a blank one, or not a string', () => {
    expect(projectSiteAddress(withFacts({}))).toBeNull()
    expect(projectSiteAddress(withFacts({ site_address: '   ' }))).toBeNull()
    expect(projectSiteAddress(withFacts({ site_address: 42 }))).toBeNull()
    expect(projectSiteAddress({ profile: null as unknown as Project['profile'] })).toBeNull()
  })
})

describe('the city a project card names', () => {
  test.each([
    ['Janis-Joplin-Promenade 12, 1220 Wien', 'Wien'],
    ['Hauptstraße 40, 4040 Linz', 'Linz'],
    ['Seestadtstraße 1, Wien', 'Wien'],
    ['Graz', 'Graz'],
    ['Marktplatz 3, D-80331 München', 'München'],
  ])('reads %s as %s', (address, city) => {
    expect(projectCity(withFacts({ site_address: address }))).toBe(city)
  })

  test('names none without an address', () => {
    expect(projectCity(withFacts({}))).toBeNull()
  })
})
