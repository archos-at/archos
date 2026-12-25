// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { CONTACT_EMAIL, PRODUCT_NAME, WORKSPACE_PROVIDER } from '@/lib/brand'
import { RELEASED_BY, resolveJurisdiction, type ReleasedJurisdiction } from './jurisdiction'
import { releasedCountries } from './resolve'
import type { KnowledgeContext } from './wire'

const released: ReleasedJurisdiction[] = [
  { territoryId: 'AT', name: 'Österreich', aliases: ['Austria'] },
  { territoryId: 'AT-5', name: 'Salzburg', aliases: [] },
  { territoryId: 'AT-6', name: 'Steiermark', aliases: ['Styria'] },
  { territoryId: 'AT-9', name: 'Wien', aliases: ['Vienna'] },
]

const bare = { gate: { state: 'core', leaves: [] } } as unknown as KnowledgeContext

const withSourceAliases = {
  ...bare,
  sources: [
    {
      key: 'at-ris',
      revisionId: 'r1',
      country: 'AT',
      config: {
        lookup: {
          territory: {
            names: { 'AT-6': 'Steiermark', 'AT-9': 'Wien', 'AT-7': 'Tirol' },
            choices: ['Wien', 'Steiermark', 'Tirol'],
            aliases: { stmk: 'Steiermark', tyrol: 'Tirol' },
          },
        },
      },
    },
  ],
} as unknown as KnowledgeContext

describe('resolveJurisdiction', () => {
  it.each([
    ['Wien', 'AT-9', 'Wien'],
    ['wien', 'AT-9', 'Wien'],
    ['Vienna', 'AT-9', 'Wien'],
    ['AT-9', 'AT-9', 'Wien'],
    ['AT-5', 'AT-5', 'Salzburg'],
    ['Salzburg', 'AT-5', 'Salzburg'],
    ['AT', 'AT', 'Österreich'],
    ['Österreich', 'AT', 'Österreich'],
    ['oesterreich', 'AT', 'Österreich'],
    ['Styria', 'AT-6', 'Steiermark'],
  ])('resolves %s against the released territory records alone', (token, territoryId, name) => {
    expect(resolveJurisdiction(released, bare, token)).toEqual({ ok: true, jurisdiction: { territoryId, name } })
  })

  it('takes a released source’s aliases as further spellings of a released territory', () => {
    expect(resolveJurisdiction(released, withSourceAliases, 'Stmk')).toEqual({ ok: true, jurisdiction: { territoryId: 'AT-6', name: 'Steiermark' } })
  })

  it('never resolves to a territory a source names but no released record holds', () => {
    expect(resolveJurisdiction(released, withSourceAliases, 'Tyrol')).toMatchObject({ ok: false, reason: 'unknown' })
  })

  it('refuses an unknown name with the accepted candidates', () => {
    const result = resolveJurisdiction(released, bare, 'Atlantis')

    expect(result).toMatchObject({ ok: false, reason: 'unknown' })
    if (result.ok) throw new Error('expected refusal')
    expect(result.message).toContain("jurisdiction 'Atlantis' is not a released territory")
    expect(result.message).toContain('Wien')
    expect(result.candidates.map((candidate) => candidate.territoryId)).toEqual(['AT', 'AT-5', 'AT-6', 'AT-9'])
  })

  it('refuses an ambiguous token with every matching territory', () => {
    const twins: ReleasedJurisdiction[] = [
      { territoryId: 'XA-1', name: 'Hill', aliases: [] },
      { territoryId: 'XA-2', name: 'Hill', aliases: [] },
    ]
    const result = resolveJurisdiction(twins, bare, 'Hill')

    expect(result).toMatchObject({ ok: false, reason: 'ambiguous' })
    if (result.ok) throw new Error('expected refusal')
    expect(result.candidates).toHaveLength(2)
    expect(result.message).toContain('matches more than one territory')
  })

  it('says when no released territory record is readable, and who releases one: nobody in the office', () => {
    const refused = resolveJurisdiction([], withSourceAliases, 'Steiermark')
    expect(refused).toMatchObject({ ok: false, reason: 'unavailable', candidates: [] })
    if (refused.ok) throw new Error('expected refusal')
    expect(refused.message).toContain(`Only ${WORKSPACE_PROVIDER} releases`)
    expect(refused.message).toContain('nobody in the office can')
  })

  it('names who releases building law in the office’s words, with how to reach them', () => {
    expect(RELEASED_BY).toContain(`provider of this office’s ${PRODUCT_NAME} workspace`)
    expect(RELEASED_BY).toContain(CONTACT_EMAIL)
    expect(RELEASED_BY.toLowerCase()).not.toContain('platform operator')
  })
})

describe('releasedCountries', () => {
  it('names each entitled country with a released country or state, once', () => {
    expect(releasedCountries(released, ['DE', 'AT'])).toEqual(['AT'])
  })

  it('names none for an office entitled to a country nothing of which is released, or to none', () => {
    expect(releasedCountries([], ['AT'])).toEqual([])
    expect(releasedCountries(released, [])).toEqual([])
  })
})
