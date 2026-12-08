import type { GeocodingClient } from '@/lib/geocoding/client'
import { GEOCODE_DEFAULT_LIMIT, type GeocodeResult } from '@/lib/geocoding/types'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { RegisterSite } from '@/lib/site-resolution/wire'

export type AddressOption = { kind: 'register'; site: RegisterSite } | { kind: 'map'; place: GeocodeResult }

export interface AddressSearchAnswer {
  options: AddressOption[]
  registerOff: boolean
  mapOff: boolean
}

export interface AddressSearchSources {
  geocoder: GeocodingClient
  sites?: SiteResolutionClient
  registerOff: boolean
  mapOff: boolean
}

async function registerSites(sites: SiteResolutionClient, query: string, signal: AbortSignal): Promise<RegisterSite[] | 'off'> {
  try {
    const answer = await sites.resolve(query, { signal })
    if (answer === 'off') return 'off'
    return answer.status === 'verified' ? [answer.site] : answer.candidates
  } catch {
    return []
  }
}

async function mapPlaces(geocoder: GeocodingClient, query: string, signal: AbortSignal): Promise<GeocodeResult[] | 'off'> {
  try {
    const answer = await geocoder.search(query, GEOCODE_DEFAULT_LIMIT, { signal })
    return answer.enabled ? answer.results : 'off'
  } catch {
    return []
  }
}

export async function searchAddress(query: string, sources: AddressSearchSources, signal: AbortSignal): Promise<AddressSearchAnswer> {
  let registerOff = sources.registerOff || !sources.sites
  if (sources.sites && !registerOff) {
    const sites = await registerSites(sources.sites, query, signal)
    if (sites === 'off') registerOff = true
    else if (sites.length > 0) return { options: sites.map((site) => ({ kind: 'register' as const, site })), registerOff, mapOff: sources.mapOff }
  }
  if (sources.mapOff) return { options: [], registerOff, mapOff: true }
  const places = await mapPlaces(sources.geocoder, query, signal)
  if (places === 'off') return { options: [], registerOff, mapOff: true }
  return { options: places.map((place) => ({ kind: 'map' as const, place })), registerOff, mapOff: false }
}
