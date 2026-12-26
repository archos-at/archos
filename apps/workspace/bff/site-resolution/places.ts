import { countryOf } from './parse'
import { placeKey } from './normalize'
import { isNear, soundOf, tidyLine } from './spelling'
import type { ActiveRelease, PlaceRow } from './store'

export interface TypedPlace {
  key: string | null
  postcode: string | null
  statedCountry: string | null
}

export interface FoundPlace {
  release: ActiveRelease
  municipalityCode: string
  municipality: string
  name: string
  postcode: string | null
  addressCount: number
  exact: boolean
}

const MOST = 0.5
const POSTCODE = /^(?:([a-z]{1,3})-)?(\d{4,5})$/i

export function typedPlace(typed: string): TypedPlace | null {
  let statedCountry: string | null = null
  let postcode: string | null = null
  const words: string[] = []
  for (const token of tidyLine(typed).split(/[\s,]+/).filter(Boolean)) {
    const postal: RegExpExecArray | null = postcode ? null : POSTCODE.exec(token)
    const country = countryOf(postal?.[1] ?? token)
    if (country) statedCountry = country
    if (postal) postcode = postal[2]
    else if (/\d/.test(token)) return null
    else if (!country) words.push(token)
  }
  const key = placeKey(words.join(' ')) || null
  return key || postcode ? { key, postcode, statedCountry } : null
}

function nameOf(row: PlaceRow, key: string | null): string {
  const locality = row.localityName
  if (!key || !locality || locality.includes(',') || isNear(placeKey(row.municipalityName), key)) return row.municipalityName
  return isNear(placeKey(locality), key) ? locality : row.municipalityName
}

export function placesOf(rows: readonly PlaceRow[], typed: TypedPlace): FoundPlace[] {
  const places = new Map<string, FoundPlace & { byPostcode: Map<string, number> }>()
  for (const row of rows) {
    const name = nameOf(row, typed.key)
    const id = JSON.stringify([row.release.id, row.municipalityCode, name])
    const place = places.get(id) ?? {
      release: row.release,
      municipalityCode: row.municipalityCode,
      municipality: row.municipalityName,
      name,
      postcode: null,
      addressCount: 0,
      exact: typed.key !== null && soundOf(placeKey(name)) === soundOf(typed.key),
      byPostcode: new Map<string, number>(),
    }
    place.addressCount += row.addressCount
    place.byPostcode.set(row.postcode, (place.byPostcode.get(row.postcode) ?? 0) + row.addressCount)
    places.set(id, place)
  }
  const near = [...places.values()].filter((place) => typed.key !== null && isNear(placeKey(place.name), typed.key))
  return (near.length > 0 ? near : [...places.values()])
    .map(({ byPostcode, ...place }) => {
      const [postcode, count] = [...byPostcode].sort((a, b) => b[1] - a[1])[0]
      return { ...place, postcode: typed.postcode || count > place.addressCount * MOST ? postcode : null }
    })
    .sort((a, b) => Number(b.exact) - Number(a.exact) || b.addressCount - a.addressCount || a.name.localeCompare(b.name))
}
