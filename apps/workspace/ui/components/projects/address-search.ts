import type { GeocodingClient } from '@/lib/geocoding/client'
import { GEOCODE_DEFAULT_LIMIT, type GeocodeResult } from '@/lib/geocoding/types'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { PlaceSuggestion, SiteCandidate, StreetSuggestion } from '@/lib/site-resolution/wire'

export type AddressOption =
  | { kind: 'address'; site: SiteCandidate }
  | { kind: 'street'; street: StreetSuggestion }
  | { kind: 'town'; town: PlaceSuggestion }
  | { kind: 'map'; place: GeocodeResult }

export interface AddressSearchUpdate {
  options: AddressOption[]
  registerOff: boolean
  mapOff: boolean
  attribution: string | null
  registerFailed: boolean
  pending: boolean
}

export interface AddressSearchSources {
  geocoder: GeocodingClient
  sites?: SiteResolutionClient
  registerOff: boolean
  mapOff: boolean
}

interface RegisterAnswer {
  options: AddressOption[]
  attribution: string | null
  failed: boolean
}

async function registerSuggestions(sites: SiteResolutionClient, query: string, signal: AbortSignal): Promise<RegisterAnswer | 'off'> {
  try {
    const answer = await sites.search(query, { signal })
    if (answer === 'off') return 'off'
    const options = answer.suggestions.map((suggestion): AddressOption => (suggestion.kind === 'place' ? { kind: 'town', town: suggestion.place } : suggestion))
    return { options, attribution: answer.attribution, failed: false }
  } catch {
    return { options: [], attribution: null, failed: true }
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

export async function searchAddress(
  query: string,
  sources: AddressSearchSources,
  signal: AbortSignal,
  onUpdate: (update: AddressSearchUpdate) => void = () => {}
): Promise<AddressSearchUpdate> {
  const mapAbort = new AbortController()
  const stopMap = () => mapAbort.abort()
  signal.addEventListener('abort', stopMap, { once: true })
  const map = sources.mapOff ? Promise.resolve('off' as const) : mapPlaces(sources.geocoder, query, mapAbort.signal)
  const emit = (update: AddressSearchUpdate): AddressSearchUpdate => {
    if (!signal.aborted) onUpdate(update)
    return update
  }
  try {
    let registerOff = sources.registerOff || !sources.sites
    let attribution: string | null = null
    let registerFailed = false
    if (sources.sites && !registerOff) {
      const register = await registerSuggestions(sources.sites, query, signal)
      if (register === 'off') registerOff = true
      else if (register.options.length > 0) {
        stopMap()
        return emit({ options: register.options, registerOff, mapOff: sources.mapOff, attribution: register.attribution, registerFailed: false, pending: false })
      } else {
        attribution = register.attribution
        registerFailed = register.failed
      }
      if (!sources.mapOff) emit({ options: [], registerOff, mapOff: false, attribution, registerFailed, pending: true })
    }
    const places = await map
    if (places === 'off') return emit({ options: [], registerOff, mapOff: true, attribution, registerFailed, pending: false })
    return emit({ options: places.map((place) => ({ kind: 'map', place })), registerOff, mapOff: false, attribution, registerFailed, pending: false })
  } finally {
    signal.removeEventListener('abort', stopMap)
  }
}
