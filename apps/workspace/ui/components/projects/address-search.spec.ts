/**
 * @vitest-environment node
 */
import { describe, expect, test, vi } from 'vitest'
import { FIXTURE_LOCATION } from '@/app/dev/_fixtures/project-intake'
import type { GeocodingClient } from '@/lib/geocoding/client'
import type { GeocodeResponse } from '@/lib/geocoding/types'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { SiteCandidate, SiteSearchResponse } from '@/lib/site-resolution/wire'
import { searchAddress, type AddressSearchUpdate } from './address-search'

const SITE = { addressId: 'at-bev:42', label: 'Herrengasse 16, 8010 Graz' } as SiteCandidate
const ATTRIBUTION = '© Österreichisches Adressregister'

const found = (suggestions: SiteSearchResponse['suggestions']): SiteSearchResponse => ({ register: true, attribution: ATTRIBUTION, suggestions })
const sites = (answer: Promise<SiteSearchResponse | 'off'>): SiteResolutionClient => ({ search: vi.fn(() => answer), resolve: vi.fn(), setSite: vi.fn() })
const geocoder = (answer: Promise<GeocodeResponse>): GeocodingClient & { search: ReturnType<typeof vi.fn> } => ({ search: vi.fn(() => answer) })
const mapHit = Promise.resolve({ enabled: true, results: [FIXTURE_LOCATION] })
const never = <T>() => new Promise<T>(() => {})

function run(register: Promise<SiteSearchResponse | 'off'>, map: Promise<GeocodeResponse>, signal = new AbortController().signal) {
  const updates: AddressSearchUpdate[] = []
  const map$ = geocoder(map)
  const done = searchAddress('Herrengasse 16', { geocoder: map$, sites: sites(register), registerOff: false, mapOff: false }, signal, (update) => updates.push(update))
  return { updates, map: map$, done }
}

describe('searchAddress', () => {
  test('asks the register and the map at once, and register hits stop the map', async () => {
    const { map, done } = run(Promise.resolve(found([{ kind: 'address', site: SITE }])), never())
    expect(map.search).toHaveBeenCalledTimes(1)
    const answer = await done
    expect(answer).toMatchObject({ options: [{ kind: 'address', site: SITE }], attribution: ATTRIBUTION, pending: false })
    expect(map.search.mock.calls[0][2].signal.aborted).toBe(true)
  })

  test('a slow map never holds back register hits', async () => {
    const { updates, done } = run(Promise.resolve(found([{ kind: 'address', site: SITE }])), never())
    await done
    expect(updates).toHaveLength(1)
    expect(updates[0].options).toEqual([{ kind: 'address', site: SITE }])
  })

  test('without a register hit it says it is still waiting for the map, then shows the map hits', async () => {
    const { updates, done } = run(Promise.resolve(found([])), mapHit)
    await done
    expect(updates.map((update) => update.pending)).toEqual([true, false])
    expect(updates[1].options).toEqual([{ kind: 'map', place: FIXTURE_LOCATION }])
  })

  test('the register switched off for the organization is remembered, and the map still answers', async () => {
    const answer = await run(Promise.resolve('off'), mapHit).done
    expect(answer).toMatchObject({ registerOff: true, mapOff: false, options: [{ kind: 'map' }] })
  })

  test('a failing register counts as no hit, so the map answers', async () => {
    const answer = await run(Promise.reject(new Error('500')), mapHit).done
    expect(answer).toMatchObject({ registerOff: false, registerFailed: true, options: [{ kind: 'map' }] })
  })

  test('neither source: nothing offered, the typed text stays', async () => {
    const answer = await run(Promise.resolve('off'), Promise.resolve({ enabled: false, results: [] })).done
    expect(answer).toMatchObject({ options: [], registerOff: true, mapOff: true })
  })

  test('an outdated search reports nothing', async () => {
    const controller = new AbortController()
    const { updates, done } = run(Promise.resolve(found([{ kind: 'address', site: SITE }])), never(), controller.signal)
    controller.abort()
    await done
    expect(updates).toEqual([])
  })
})
