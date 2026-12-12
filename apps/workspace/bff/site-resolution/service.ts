import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import { getProjectProfile, patchProjectProfile } from '@/lib/project-profile/profile-service'
import type { ProjectProfilePatchOperation } from '@/lib/project-profile/types'
import { competentAuthorities } from './competence'
import { houseKeysOf, narrow, outcomeOf, placeKeysOf, usablePostcode } from './match'
import type { ParsedAddress } from './parse'
import { addressReadings } from './readings'
import { houseKey, streetKey } from './normalize'
import { normalUnit, unitOnRow } from './unit'
import { readSetupRecords } from '@/lib/project-intake/setup-records'
import { registerFor, siteReferenceOf, type SiteReference } from './registers'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { chainAt } from '@/lib/base-knowledge/chain/territory-chain'
import { readTerritoryParents } from '@/lib/base-knowledge/platform/territories'
import { siteProfileOperations } from './profile'
import { activeReleases, findByAddressId, findByKeys, findStreetsByPrefix, type RegisterRow } from './store'
import {
  SITE_RESOLVE_MAX_CANDIDATES,
  type ProjectSiteSetBody,
  type ProjectSiteSetResponse,
  type RegisterSite,
  type SiteCandidate,
  type SiteResolution,
} from './wire'

type Session = Pick<AuthorizedSession, 'organizationId'>

export function today(now: Date): string {
  return now.toISOString().slice(0, 10)
}

export function candidateOf(row: RegisterRow, reference: SiteReference, unit: string | null = null): Omit<SiteCandidate, 'authority'> {
  const register = reference.registers[row.release.register]
  const state = register.stateOf(row.municipalityCode)
  return {
    addressId: `${register.id}:${row.addressId}`,
    label: `${row.streetName} ${row.houseNumber}${unit ?? ''}, ${row.postcode} ${row.municipalityName}`,
    ...(unit ? { unit } : {}),
    country: register.country,
    state: state ? { territoryId: state, name: reference.stateNames[state] ?? state, federalState: reference.federalStateToken(state) } : null,
    municipality: { territoryId: register.municipalityTerritory(row.municipalityCode), name: row.municipalityName, code: row.municipalityCode },
    locality: row.localityName,
    postcode: row.postcode,
    register: { id: register.id, referenceDate: row.release.referenceDate, attribution: row.release.attribution },
  }
}

function siteOf(row: RegisterRow, chain: readonly string[], reference: SiteReference, unit: string | null): Omit<RegisterSite, 'authority'> {
  return { ...candidateOf(row, reference, unit), chain: [...chain] }
}

type UnitOf = (row: RegisterRow) => string | null

function typedUnit(parsed: ParsedAddress): UnitOf {
  const unit = parsed.doorless ? parsed.houseNumber.slice(parsed.doorless.length) : null
  return (row) => unitOnRow(row.houseKey, houseKey(parsed.houseNumber), unit)
}

async function recordedChains(session: Session, territoryIds: readonly string[], day: string): Promise<Map<string, string[]>> {
  const chains = new Map<string, string[]>()
  await withTenant({ organizationId: session.organizationId }, async () => {
    for (const territoryId of new Set(territoryIds)) {
      const parents = await readTerritoryParents(getDb(), session.organizationId, territoryId)
      chains.set(territoryId, parents.has(territoryId) ? chainAt(territoryId, day, (id) => parents.get(id)) : [])
    }
  })
  return chains
}

async function withAuthorities(
  session: Session,
  rows: readonly RegisterRow[],
  now: Date,
  reference: SiteReference,
  unitOf: UnitOf = () => null
): Promise<RegisterSite[]> {
  const shown = rows.slice(0, SITE_RESOLVE_MAX_CANDIDATES)
  const territoryOf = (row: RegisterRow) => reference.registers[row.release.register].municipalityTerritory(row.municipalityCode)
  const chains = await recordedChains(session, shown.map(territoryOf), today(now))
  const sites = shown.map((row) => siteOf(row, chains.get(territoryOf(row)) ?? [], reference, unitOf(row)))
  const authorities = await competentAuthorities(session.organizationId, sites.map((site) => site.chain), today(now))
  return sites.map((site, index) => ({ ...site, authority: authorities[index] }))
}

export function registersFor(parsed: Pick<ParsedAddress, 'statedCountry'>, reference: SiteReference): string[] {
  if (!parsed.statedCountry) return Object.keys(reference.registers)
  const register = registerFor(reference, parsed.statedCountry)
  return register ? [register.id] : []
}

type Unverified = Extract<SiteResolution, { status: 'unverified' }>

type Lookup = { status: 'no_register' } | { status: 'searched'; outcome: ReturnType<typeof outcomeOf> }

async function lookUp(session: Session, parsed: ParsedAddress, reference: SiteReference): Promise<Lookup> {
  const releases = await activeReleases(session.organizationId, registersFor(parsed, reference))
  const narrowed: RegisterRow[] = []
  let conflict = false
  let searched = 0
  for (const release of releases) {
    const register = reference.registers[release.register]
    if (!register) continue
    const postcode = usablePostcode(parsed, register.postcodeShape)
    if (parsed.postcode && !postcode && !register.crossBorderPostcodes?.test(parsed.postcode)) continue
    searched += 1
    const placeKeys = !postcode && parsed.place ? placeKeysOf(parsed.place) : null
    const query = { registers: [register.id], streetKey: streetKey(parsed.street), houseKeys: houseKeysOf(parsed), postcode, placeKeys }
    let found = await findByKeys(session.organizationId, query)
    if (found.length === 0 && (postcode || placeKeys)) {
      const named = await onlyStreetNamed(session, release.id, query.streetKey, postcode, placeKeys)
      if (named) found = await findByKeys(session.organizationId, { ...query, streetKey: named })
    }
    const result = narrow(parsed, found, register.postcodeShape)
    narrowed.push(...result.rows)
    conflict ||= result.conflict
  }
  return searched === 0 ? { status: 'no_register' } : { status: 'searched', outcome: outcomeOf(narrowed, conflict) }
}

async function onlyStreetNamed(
  session: Session,
  releaseId: string,
  prefix: string,
  postcode: string | null,
  placeKeys: readonly string[] | null
): Promise<string | null> {
  const streets = await findStreetsByPrefix(session.organizationId, { releaseIds: [releaseId], streetPrefix: prefix, postcode, placePrefixes: placeKeys })
  const keys = new Set(streets.filter((street) => !placeKeys || street.placeKeys.some((key) => placeKeys.includes(key))).map((street) => street.streetKey))
  return keys.size === 1 ? [...keys][0] : null
}

function rank(lookup: Lookup, parsed: ParsedAddress): number {
  if (lookup.status === 'no_register') return 0
  if (lookup.outcome.status === 'one') return parsed.place ? 4 : 3
  return lookup.outcome.rows.length > 0 ? 2 : 1
}

export async function resolveSite(session: Session, typed: string, now = new Date()): Promise<SiteResolution> {
  const readings = addressReadings(typed)
  const unverified = (parsed: ParsedAddress | null, reason: Unverified['reason'], candidates: RegisterSite[] = []): SiteResolution => ({
    status: 'unverified',
    typed,
    reason,
    statedCountry: parsed?.statedCountry ?? null,
    candidates,
  })
  if (readings.length === 0) return unverified(null, 'incomplete')
  const reference = siteReferenceOf(await readSetupRecords(session.organizationId), today(now))
  let best: { parsed: ParsedAddress; lookup: Lookup } | null = null
  for (const parsed of readings) {
    const lookup = await lookUp(session, parsed, reference)
    if (!best || rank(lookup, parsed) > rank(best.lookup, best.parsed)) best = { parsed, lookup }
    if (rank(lookup, parsed) === 4) break
  }
  const { parsed, lookup } = best ?? { parsed: readings[0], lookup: { status: 'no_register' } as Lookup }
  if (lookup.status === 'no_register') return unverified(parsed, 'no_register')
  const outcome = lookup.outcome
  const unitOf = typedUnit(parsed)
  if (!parsed.place)
    return unverified(parsed, outcome.status === 'one' ? 'incomplete' : outcome.reason, await withAuthorities(session, outcome.status === 'one' ? [outcome.row] : outcome.rows, now, reference, unitOf))
  if (outcome.status === 'one') {
    const [site] = await withAuthorities(session, [outcome.row], now, reference, unitOf)
    return { status: 'verified', typed, site }
  }
  return unverified(parsed, outcome.reason, await withAuthorities(session, outcome.rows, now, reference, unitOf))
}

async function siteById(session: Session, addressId: string, unit: string | null, now: Date): Promise<RegisterSite | null> {
  const separator = addressId.indexOf(':')
  const reference = siteReferenceOf(await readSetupRecords(session.organizationId), today(now))
  const register = reference.registers[addressId.slice(0, separator)]
  if (!register) return null
  const row = await findByAddressId(session.organizationId, register.id, addressId.slice(separator + 1))
  if (!row) return null
  const [site] = await withAuthorities(session, [row], now, reference, () => unit)
  return site
}

export async function setProjectSite(
  session: AuthorizedSession,
  projectId: string,
  body: ProjectSiteSetBody,
  now = new Date()
): Promise<ProjectSiteSetResponse> {
  if (Boolean(body.addressId) === Boolean(body.typed)) throw new BadRequestError('Give exactly one of addressId and typed.')
  if (body.unit && !body.addressId) throw new BadRequestError('A unit goes with an addressId; a typed line carries its own.')
  let resolution: SiteResolution
  if (body.addressId) {
    const site = await siteById(session, body.addressId, body.unit ? normalUnit(body.unit) : null, now)
    if (!site) throw new NotFoundError('No address with that id in the register this cell holds.')
    resolution = { status: 'verified', typed: site.label, site }
  } else {
    resolution = await resolveSite(session, body.typed ?? '', now)
  }
  const { profile } = await getProjectProfile(session, projectId)
  const operations: ProjectProfilePatchOperation[] = siteProfileOperations(resolution, session.userId, now, profile)
  const patched = await patchProjectProfile(session, projectId, operations, undefined, { registerEvidence: true })
  return { resolution, profileVersion: patched.profileVersion }
}
