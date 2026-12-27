import { describe, expect, it } from 'vitest'
import { emptyProjectProfile } from '@/lib/project-profile/patch-engine'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import type { ProjectProfile } from '@/lib/project-profile/types'
import { planDecisions } from './decisions'
import { contradictingAlternatives, fullerStatement, sameStatement, withoutSettledSpellings } from './same-statement'

const NOW = '2026-12-22T09:00:00.000Z'
const address = (a: string, b: string): boolean => sameStatement('site_address', a, b) && sameStatement('site_address', b, a)

describe('two spellings of an address', () => {
  it.each([
    ['another order', 'Lacknergasse 12, 1180 Wien', '1180 Wien, Lacknergasse 12'],
    ['no comma', 'Lacknergasse 12 1180 Wien', 'Lacknergasse 12, 1180 Wien'],
    ['the street written short', 'Währinger Str. 7, 1090 Wien', 'WÄHRINGER STRASSE 7, 1090 Wien'],
    ['a staircase and a door', 'Lacknergasse 12, 1180 Wien', 'Lacknergasse 12/3, 1180 Wien'],
    ['a door in words', 'Lacknergasse 12, 1180 Wien', 'Lacknergasse 12 Stiege 2 Top 5, 1180 Wien'],
    ['no postal code on one side', 'Lacknergasse 12, Wien', 'Lacknergasse 12, 1180 Wien'],
    ['the district named too', 'Lacknergasse 12, 1180 Wien', 'Lacknergasse 12, 1180 Wien Währing'],
    ['the country named too', 'Lacknergasse 12, 1180 Wien', 'Lacknergasse 12, A-1180 Wien, Österreich'],
  ])('is one statement: %s', (_, a, b) => expect(address(a, b)).toBe(true))

  it.each([
    ['another house', 'Lacknergasse 12, 1180 Wien', 'Lacknergasse 14, 1180 Wien'],
    ['a range of houses', 'Lacknergasse 12, 1180 Wien', 'Lacknergasse 12-14, 1180 Wien'],
    ['a house with a letter', 'Lacknergasse 12, 1180 Wien', 'Lacknergasse 12a, 1180 Wien'],
    ['another street with the same words', 'Hauptstraße 12, Wien', 'Wiener Hauptstraße 12, Wien'],
    ['another place', 'Hauptstraße 12, 2020 Hollabrunn', 'Hauptstraße 12, 8010 Graz'],
    ['two villages of one postal code', 'Hauptstraße 12, 3753 Geras', 'Hauptstraße 12, 3753 Dallein'],
    ['no house number on one side', 'Lacknergasse, 1180 Wien', 'Lacknergasse 12, 1180 Wien'],
  ])('is a contradiction: %s', (_, a, b) => expect(address(a, b)).toBe(false))

  it('counts for an address only', () => {
    expect(sameStatement('project_name', 'Lacknergasse 12, 1180 Wien', '1180 Wien, Lacknergasse 12')).toBe(false)
  })

  it('keeps the fuller one', () => {
    const [short, full] = ['Lacknergasse 12, Wien', 'Lacknergasse 12, 1180 Wien']
    expect(fullerStatement('site_address', short, full)).toBe(full)
    expect(fullerStatement('site_address', full, short)).toBe(full)
  })
})

describe('a profile written before the rule', () => {
  const profile: ProjectProfile = {
    ...emptyProjectProfile(),
    assumptions: {
      site_address: {
        value: 'Lacknergasse 12, 1180 Wien',
        status: 'unconfirmed',
        reason: 'r',
        source: 'agent_suggested',
        updatedAt: NOW,
        alternatives: [{ value: '1180 Wien, Lacknergasse 12', evidence: [], recordedAt: NOW }],
      },
    },
  }

  it('is no contradiction to the person, nor in the profile a prompt is built from', () => {
    expect(contradictingAlternatives('site_address', profile.assumptions.site_address)).toEqual([])
    expect(withoutSettledSpellings(profile).assumptions.site_address).toEqual({ ...profile.assumptions.site_address, alternatives: [] })
  })

  it('keeps every value in its place once one of them does contradict', () => {
    const alternatives = [
      { value: '1180 Wien, Lacknergasse 12', evidence: [], recordedAt: NOW },
      { value: 'Lacknergasse 14, 1180 Wien', evidence: [], recordedAt: NOW },
    ]
    expect(contradictingAlternatives('site_address', { value: 'Lacknergasse 12, 1180 Wien', alternatives })).toEqual(alternatives)
  })

  it('is handed on as it is where nothing is settled', () => {
    const alternatives = [{ value: 'Lacknergasse 14, 1180 Wien', evidence: [], recordedAt: NOW }]
    const open = { ...profile, assumptions: { site_address: { ...profile.assumptions.site_address, alternatives } } }
    expect(withoutSettledSpellings(open)).toBe(open)
  })

  it('says who confirmed a value and keeps the file it was read from', () => {
    const file = { kind: 'document' as const, fileName: 'Baubeschreibung.pdf', page: 3, quote: 'Lacknergasse 12' }
    const read = { ...profile, assumptions: { site_address: { ...profile.assumptions.site_address, alternatives: [], evidence: [file] } } }
    const { profile: next } = planDecisions(read, [{ key: 'site_address', action: 'confirm' }], { userId: 'user_mia', now: NOW, definition: projectIntakeDefinitionV1, records: [] })
    expect(next.facts.site_address.evidence).toEqual([{ kind: 'person', userId: 'user_mia', at: NOW }, file])
  })
})
