import { request, type JsonFetch } from '@/lib/api/json-client'
import { geocodeResponseSchema, type GeocodeResponse } from './types'

const defaultFetch: JsonFetch = (path, init) => fetch(path, init)

export const GEOCODE_PATH = '/api/geocode'

export interface GeocodingClient {
  search(q: string, limit?: number, init?: Pick<RequestInit, 'signal'>): Promise<GeocodeResponse>
}

export function createGeocodingClient(fetchImpl: JsonFetch = defaultFetch): GeocodingClient {
  return {
    search(q, limit, init) {
      const params = new URLSearchParams({ q })
      if (limit !== undefined) params.set('limit', String(limit))
      return request(fetchImpl, `${GEOCODE_PATH}?${params}`, { method: 'GET', signal: init?.signal }, (value) =>
        geocodeResponseSchema.parse(value),
      )
    },
  }
}
