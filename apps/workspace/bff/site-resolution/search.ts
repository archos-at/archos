import 'server-only'
import { officeDay } from '@/lib/format'
import type { AuthorizedSession } from '@/lib/auth/types'
import { readSetupRecords } from '@/lib/project-intake/setup-records'
import { placeKeysOf } from './match'
import { houseKey, placeKey, streetKey } from './normalize'
import { placesOf, typedPlace, type FoundPlace, type TypedPlace } from './places'
import { rankAddresses, rankStreets } from './ranking'
import { looseReadings, type Reading } from './readings'
import { behindHyphen, unitOnRow } from './unit'
import { siteReferenceOf, type SiteReference } from './registers'
import { candidateOf, registersFor } from './service'
import {
  activeReleases,
  findAddressesByPrefix,
  findPlaces,
  findStreetsByPrefix,
  findStreetsIn,
  type ActiveRelease,
  type PrefixQuery,
  type StreetRow,
} from './store'
import { SITE_SEARCH_MAX_SUGGESTIONS, type SiteSearchResponse, type SiteSuggestion } from './wire'

type Session = Pick<AuthorizedSession, 'organizationId'>

const MAX_PLACES = 3
const MAX_GUESSED_STREETS = 3
const FEW = 4

interface Searching {
  session: Session
  reference: SiteReference
  releases: readonly ActiveRelease[]
  signal?: AbortSignal
}

interface SearchOptions {
  widely?: boolean
  signal?: AbortSignal
}

type Look = (reading: Reading) => Promise<SiteSuggestion[]>

function prefixQueries({ reference, releases }: Searching, reading: Reading, loosely = false): PrefixQuery[] {
  const own = new Set(registersFor(reading, reference))
  const streetPrefix = streetKey(reading.street)
  if (!streetPrefix) return []
  return releases.flatMap((release) => {
    const register = own.has(release.register) ? reference.registers[release.register] : undefined
    if (!register) return []
    const postcode = reading.postcode && register.postcodeShape.test(reading.postcode) ? reading.postcode : null
    if (reading.postcode && !postcode && !register.crossBorderPostcodes?.test(reading.postcode)) return []
    return [{ releaseIds: [release.id], streetPrefix, postcode, placePrefixes: !postcode && reading.place ? placeKeysOf(reading.place) : null, loosely }]
  })
}

function stateName(reference: SiteReference, register: string, municipalityCode: string): string | null {
  const state = reference.registers[register]?.stateOf(municipalityCode) ?? null
  return state ? (reference.stateNames[state] ?? state) : null
}

function streetSuggestion(row: StreetRow, reference: SiteReference, number = ''): SiteSuggestion {
  const line = number ? `${row.streetName} ${number}` : row.streetName
  return {
    kind: 'street',
    street: {
      streetName: row.streetName,
      postcode: row.postcode,
      municipality: row.municipalityName,
      locality: row.localityName,
      state: stateName(reference, row.release.register, row.municipalityCode),
      addressCount: row.addressCount,
      fill: `${line}, ${row.postcode} ${row.municipalityName}`,
      caret: line.length,
    },
  }
}

function placeSuggestion(place: FoundPlace, reference: SiteReference): SiteSuggestion {
  return {
    kind: 'place',
    place: {
      name: place.name,
      postcode: place.postcode,
      municipality: place.municipality,
      state: stateName(reference, place.release.register, place.municipalityCode),
      fill: [place.postcode, place.name].filter(Boolean).join(' '),
    },
  }
}

async function streetRows(searching: Searching, reading: Reading, loosely = false): Promise<StreetRow[]> {
  const queries = prefixQueries(searching, reading, loosely)
  const rows = (await Promise.all(queries.map((query) => findStreetsByPrefix(searching.session.organizationId, query)))).flat()
  return rankStreets(rows, reading, SITE_SEARCH_MAX_SUGGESTIONS)
}

async function streetsNamed(searching: Searching, reading: Reading): Promise<SiteSuggestion[]> {
  const number = reading.houseNumber ? `${reading.houseNumber}${reading.unit ?? ''}` : ''
  return (await streetRows(searching, reading)).map((row) => streetSuggestion(row, searching.reference, number))
}

async function addressesNamed(searching: Searching, reading: Reading): Promise<SiteSuggestion[]> {
  if (!reading.houseNumber) return streetsNamed(searching, reading)
  const housePrefix = houseKey(reading.houseNumber)
  const typedHouse = houseKey(`${reading.houseNumber}${reading.unit ?? ''}`)
  const queries = prefixQueries(searching, reading)
  const rows = (await Promise.all(queries.map((query) => findAddressesByPrefix(searching.session.organizationId, { ...query, housePrefix })))).flat()
  return rankAddresses(rows, reading, SITE_SEARCH_MAX_SUGGESTIONS).map(
    (row): SiteSuggestion => ({ kind: 'address', site: candidateOf(row, searching.reference, unitOnRow(row.houseKey, typedHouse, reading.unit)) })
  )
}

function doorSplit(reading: Reading): Reading[] {
  const hyphened = reading.houseNumber && !reading.unit ? behindHyphen(reading.houseNumber) : null
  return hyphened ? [{ ...reading, houseNumber: hyphened.building, unit: hyphened.unit }] : []
}

async function placeCorrected(searching: Searching, reading: Reading): Promise<Reading> {
  if (!reading.place || reading.postcode) return reading
  const typed: TypedPlace = { key: placeKey(reading.place), postcode: null, statedCountry: reading.statedCountry }
  if ((await placesNamed(searching, typed)).length > 0) return reading
  const [place] = await placesNamed(searching, typed, true)
  return place ? { ...reading, place: place.name } : reading
}

async function guessed(searching: Searching, typed: Reading): Promise<SiteSuggestion[]> {
  const reading = await placeCorrected(searching, typed)
  if (reading !== typed) {
    const found = await addressesNamed(searching, reading)
    if (found.length > 0) return found
  }
  const rows = await streetRows(searching, reading, true)
  if (!reading.houseNumber) return rows.map((row) => streetSuggestion(row, searching.reference))
  const streets = rows.filter((row, index) => rows.findIndex((other) => other.streetKey === row.streetKey) === index).slice(0, MAX_GUESSED_STREETS)
  const found = await Promise.all(streets.map((row) => addressesNamed(searching, { ...reading, street: row.streetName })))
  const addresses = distinct(found.flat())
  return addresses.length > 0 ? addresses : rows.map((row) => streetSuggestion(row, searching.reference, `${reading.houseNumber}${reading.unit ?? ''}`))
}

async function firstFound(readings: readonly Reading[], look: Look): Promise<SiteSuggestion[]> {
  const found = await Promise.all(readings.map(look))
  return found.find((suggestions) => suggestions.length > 0) ?? []
}

async function placesNamed({ session, reference, releases }: Searching, typed: TypedPlace, loosely = false): Promise<FoundPlace[]> {
  const own = new Set(registersFor(typed, reference))
  const queries = releases.filter(({ register }) => own.has(register) && (!typed.postcode || reference.registers[register]?.postcodeShape.test(typed.postcode)))
  const rows = await Promise.all(queries.map(({ id }) => findPlaces(session.organizationId, { releaseIds: [id], key: typed.key, postcode: typed.postcode, loosely })))
  return placesOf(rows.flat(), typed)
}

async function streetsIn(searching: Searching, typed: TypedPlace, place: FoundPlace): Promise<SiteSuggestion[]> {
  const placePrefixes = typed.key ? [placeKey(place.name)] : null
  const rows = await findStreetsIn(searching.session.organizationId, { releaseIds: [place.release.id], postcode: typed.postcode, placePrefixes })
  return rows.slice(0, SITE_SEARCH_MAX_SUGGESTIONS).map((row) => streetSuggestion(row, searching.reference))
}

function keyOf(suggestion: SiteSuggestion): string {
  if (suggestion.kind === 'address') return suggestion.site.addressId
  return suggestion.kind === 'street' ? `street ${suggestion.street.fill}` : `place ${suggestion.place.fill} ${suggestion.place.municipality}`
}

function distinct(suggestions: readonly SiteSuggestion[]): SiteSuggestion[] {
  const seen = new Set<string>()
  return suggestions.filter((suggestion) => !seen.has(keyOf(suggestion)) && seen.add(keyOf(suggestion))).slice(0, SITE_SEARCH_MAX_SUGGESTIONS)
}

async function withPlaces(searching: Searching, typed: TypedPlace, streets: readonly SiteSuggestion[], loosely = false): Promise<SiteSuggestion[]> {
  const found = await placesNamed(searching, typed, loosely)
  if (found.length === 0) return [...streets]
  const places = found.slice(0, MAX_PLACES).map((place) => placeSuggestion(place, searching.reference))
  if (found[0].exact || typed.postcode || loosely) return distinct([...places, ...(await streetsIn(searching, typed, found[0])), ...streets])
  const biggest = streets[0]?.kind === 'street' ? streets[0].street.addressCount : 0
  return distinct(found[0].addressCount > biggest ? [...places, ...streets] : [...streets.slice(0, SITE_SEARCH_MAX_SUGGESTIONS - places.length), ...places])
}

async function suggestionsFor(searching: Searching, typed: string, readings: readonly Reading[]): Promise<SiteSuggestion[]> {
  const named: Look = (reading) => addressesNamed(searching, reading)
  let streets = await firstFound(readings, named)
  if (searching.signal?.aborted) return []
  if (streets.length === 0) streets = await firstFound(readings.flatMap(doorSplit), named)
  const place = typedPlace(typed)
  if (searching.signal?.aborted) return []
  const found = place ? await withPlaces(searching, place, streets) : streets
  const anywhere = readings.every((reading) => !reading.place && !reading.postcode)
  if (found.length >= FEW || (found.length > 0 && !anywhere)) return found
  if (searching.signal?.aborted) return []
  const guess: Look = (reading) => guessed(searching, reading)
  const doors = readings.flatMap((reading) => (doorSplit(reading).length > 0 ? doorSplit(reading) : [reading]))
  if (found.length > 0) return distinct([...found, ...(await firstFound(doors, guess))])
  const elsewhere = doors.filter((reading) => prefixQueries(searching, reading).length > 0).map((reading) => ({ ...reading, place: null, postcode: null }))
  const steps: (() => Promise<SiteSuggestion[]>)[] = [
    () => firstFound(readings, (reading) => streetsNamed(searching, reading)),
    async () => {
      const guessedStreets = await firstFound(doors, guess)
      return place ? withPlaces(searching, place, guessedStreets, true) : guessedStreets
    },
    () => (place?.postcode ? withPlaces(searching, { ...place, key: null }, []) : Promise.resolve([])),
    () => firstFound(elsewhere, named),
    () => firstFound(elsewhere, guess),
  ]
  for (const step of steps) {
    if (searching.signal?.aborted) return []
    const suggestions = await step()
    if (suggestions.length > 0) return suggestions
  }
  return []
}

export async function searchSites(session: Session, typed: string, now = new Date(), { widely = false, signal }: SearchOptions = {}): Promise<SiteSearchResponse> {
  const readings = looseReadings(typed)
  const place = widely ? typedPlace(typed) : null
  const reference = siteReferenceOf(await readSetupRecords(session.organizationId), officeDay(now))
  const registers = [...new Set([...readings, ...(place ? [place] : [])].flatMap((reading) => registersFor(reading, reference)))]
  const releases = await activeReleases(session.organizationId, registers)
  if (releases.length === 0) return { register: false, attribution: null, suggestions: [] }
  const attribution = [...new Set(releases.map((release) => release.attribution))].join(' · ')
  const searching: Searching = { session, reference, releases, signal }
  const suggestions = widely ? await suggestionsFor(searching, typed, readings) : await firstFound(readings, (reading) => addressesNamed(searching, reading))
  return { register: true, attribution, suggestions }
}
