/**
 * @vitest-environment node
 */
import { describe, expect, test, vi } from 'vitest'
import { FIXTURE_LOCATION } from '@/app/dev/_fixtures/project-intake'
import type { GeocodingClient } from '@/lib/geocoding/client'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { RegisterSite, SiteResolution } from '@/lib/site-resolution/wire'
import { searchAddress } from './address-search'

const SITE = { addressId: 'at-bev:42', label: 'Herrengasse 16, 8010 Graz' } as RegisterSite

const sites = (answer: SiteResolution | 'off'): SiteResolutionClient => ({ resolve: vi.fn(async () => answer), setSite: vi.fn() })
const geocoder = (enabled = true): GeocodingClient => ({ search: vi.fn(async () => ({ enabled, results: enabled ? [FIXTURE_LOCATION] : [] })) })
const unverified = (candidates: RegisterSite[]): SiteResolution => ({ status: 'unverified', typed: 'x', reason: 'no_register_hit', statedCountry: null, candidates })
const signal = new AbortController().signal

describe('searchAddress', () => {
  test('register candidates come first, and the map is not asked', async () => {
    const map = geocoder()
    const answer = await searchAddress('Herrengasse 16', { geocoder: map, sites: sites(unverified([SITE])), registerOff: false, mapOff: false }, signal)
    expect(answer.options).toEqual([{ kind: 'register', site: SITE }])
    expect(map.search).not.toHaveBeenCalled()
  })

  test('a verified line is its one register site', async () => {
    const answer = await searchAddress('Herrengasse 16, Graz', { geocoder: geocoder(), sites: sites({ status: 'verified', typed: 'x', site: SITE }), registerOff: false, mapOff: false }, signal)
    expect(answer.options).toEqual([{ kind: 'register', site: SITE }])
  })

  test('no register hit falls back to the map, marked as a map hit', async () => {
    const answer = await searchAddress('Mariahilfer Straße 1', { geocoder: geocoder(), sites: sites(unverified([])), registerOff: false, mapOff: false }, signal)
    expect(answer.options).toEqual([{ kind: 'map', place: FIXTURE_LOCATION }])
  })

  test('the register switched off for the organization is remembered, and the map still answers', async () => {
    const answer = await searchAddress('Mariahilfer Straße 1', { geocoder: geocoder(), sites: sites('off'), registerOff: false, mapOff: false }, signal)
    expect(answer).toMatchObject({ registerOff: true, mapOff: false, options: [{ kind: 'map' }] })
  })

  test('neither source: nothing offered, the typed text stays', async () => {
    const answer = await searchAddress('Mariahilfer Straße 1', { geocoder: geocoder(false), sites: sites('off'), registerOff: false, mapOff: false }, signal)
    expect(answer).toEqual({ options: [], registerOff: true, mapOff: true })
  })
})
