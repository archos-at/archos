import 'server-only'
import { officeDay } from '@/lib/format'
import type { AuthorizedSession } from '@/lib/auth/types'
import { readSetupRecords } from '@/lib/project-intake/setup-records'
import { placeKeysOf } from './match'
import { houseKey, streetKey } from './normalize'
import { rankAddresses, rankStreets } from './ranking'
import { looseReadings, type Reading } from './readings'
import { unitOnRow } from './unit'
import { siteReferenceOf, type SiteReference } from './registers'
import { candidateOf, registersFor } from './service'
import { activeReleases, findAddressesByPrefix, findStreetsByPrefix, type ActiveRelease, type PrefixQuery, type StreetRow } from './store'
import { SITE_SEARCH_MAX_SUGGESTIONS, type SiteSearchResponse, type SiteSuggestion } from './wire'

type Session = Pick<AuthorizedSession, 'organizationId'>

function prefixQuery(release: ActiveRelease, reading: Reading, reference: SiteReference): PrefixQuery | null {
  const register = reference.registers[release.register]
  if (!register) return null
  const postcode = reading.postcode && register.postcodeShape.test(reading.postcode) ? reading.postcode : null
  if (reading.postcode && !postcode && !register.crossBorderPostcodes?.test(reading.postcode)) return null
  return {
    releaseIds: [release.id],
    streetPrefix: streetKey(reading.street),
    postcode,
    placePrefixes: !postcode && reading.place ? placeKeysOf(reading.place) : null,
  }
}

function streetSuggestion(row: StreetRow, reference: SiteReference): SiteSuggestion {
  const state = reference.registers[row.release.register]?.stateOf(row.municipalityCode) ?? null
  return {
    kind: 'street',
    street: {
      streetName: row.streetName,
      postcode: row.postcode,
      municipality: row.municipalityName,
      locality: row.localityName,
      state: state ? (reference.stateNames[state] ?? state) : null,
      addressCount: row.addressCount,
      fill: `${row.streetName}, ${row.postcode} ${row.municipalityName}`,
      caret: row.streetName.length,
    },
  }
}

async function suggestionsFor(session: Session, reading: Reading, releases: readonly ActiveRelease[], reference: SiteReference): Promise<SiteSuggestion[]> {
  const queries = releases.map((release) => prefixQuery(release, reading, reference)).filter((query): query is PrefixQuery => query !== null)
  if (!streetKey(reading.street) || queries.length === 0) return []
  if (reading.houseNumber) {
    const housePrefix = houseKey(reading.houseNumber)
    const typedHouse = houseKey(`${reading.houseNumber}${reading.unit ?? ''}`)
    const rows = (await Promise.all(queries.map((query) => findAddressesByPrefix(session.organizationId, { ...query, housePrefix })))).flat()
    return rankAddresses(rows, reading, SITE_SEARCH_MAX_SUGGESTIONS).map(
      (row): SiteSuggestion => ({ kind: 'address', site: candidateOf(row, reference, unitOnRow(row.houseKey, typedHouse, reading.unit)) })
    )
  }
  const rows = (await Promise.all(queries.map((query) => findStreetsByPrefix(session.organizationId, query)))).flat()
  return rankStreets(rows, reading, SITE_SEARCH_MAX_SUGGESTIONS).map((row) => streetSuggestion(row, reference))
}

export async function searchSites(session: Session, typed: string, now = new Date()): Promise<SiteSearchResponse> {
  const readings = looseReadings(typed)
  const reference = siteReferenceOf(await readSetupRecords(session.organizationId), officeDay(now))
  const registers = [...new Set(readings.flatMap((reading) => registersFor(reading, reference)))]
  const releases = await activeReleases(session.organizationId, registers)
  if (releases.length === 0) return { register: false, attribution: null, suggestions: [] }
  const attribution = [...new Set(releases.map((release) => release.attribution))].join(' · ')
  const found = await Promise.all(
    readings.map((reading) => {
      const own = new Set(registersFor(reading, reference))
      return suggestionsFor(session, reading, releases.filter((release) => own.has(release.register)), reference)
    })
  )
  return { register: true, attribution, suggestions: found.find((suggestions) => suggestions.length > 0) ?? [] }
}
