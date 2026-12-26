import 'server-only'
import { sql, type SQL } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { nearSpellings, soundOf, soundReplacements } from './spelling'

export const MAX_MATCHES = 50

export interface ActiveRelease {
  id: string
  register: string
  referenceDate: string
  attribution: string
}

export interface RegisterRow {
  release: ActiveRelease
  addressId: string
  municipalityCode: string
  municipalityName: string
  localityName: string | null
  postcode: string
  streetName: string
  houseNumber: string
  houseKey: string
  placeKeys: string[]
}

interface RawRow extends Record<string, unknown> {
  release_id: string
  register: string
  reference_date: string | Date
  attribution: string
  address_id: string
  municipality_code: string
  municipality_name: string
  locality_name: string | null
  postcode: string
  street_name: string
  house_number: string
  house_key: string
  place_keys: string[]
}

function isoDate(value: string | Date): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10)
}

function rowOf(raw: RawRow): RegisterRow {
  return {
    release: { id: raw.release_id, register: raw.register, referenceDate: isoDate(raw.reference_date), attribution: raw.attribution },
    addressId: raw.address_id,
    municipalityCode: raw.municipality_code,
    municipalityName: raw.municipality_name,
    localityName: raw.locality_name,
    postcode: raw.postcode,
    streetName: raw.street_name,
    houseNumber: raw.house_number,
    houseKey: raw.house_key,
    placeKeys: [...(raw.place_keys ?? [])],
  }
}

const SELECT_ROW = sql`
  SELECT e.release_id, r.register, r.reference_date, r.attribution, e.address_id, e.municipality_code,
    e.municipality_name, e.locality_name, e.postcode, e.street_name, e.house_number, e.house_key, e.place_keys
  FROM address_register_entries e
  JOIN address_register_releases r ON r.id = e.release_id AND r.status = 'active'`

export async function activeReleases(organizationId: string, registers: readonly string[]): Promise<ActiveRelease[]> {
  if (registers.length === 0) return []
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<{ id: string; register: string; reference_date: string | Date; attribution: string }>(sql`
      SELECT id, register, reference_date, attribution FROM address_register_releases
      WHERE status = 'active' AND register = ANY(${sql.param([...registers])}::text[])`)
  )
  return rows.map((row) => ({ id: row.id, register: row.register, referenceDate: isoDate(row.reference_date), attribution: row.attribution }))
}

export async function findByKeys(
  organizationId: string,
  query: { registers: readonly string[]; streetKey: string; houseKeys: readonly string[]; postcode: string | null; placeKeys: readonly string[] | null }
): Promise<RegisterRow[]> {
  if (query.registers.length === 0 || query.houseKeys.length === 0) return []
  const narrowing = query.postcode
    ? sql`AND e.postcode = ${query.postcode}`
    : query.placeKeys && query.placeKeys.length > 0
      ? // The keys `placeKeysOf` gives, compared whole, as `match.ts` compares them.
        sql`AND e.place_keys && ${sql.param([...query.placeKeys])}::text[]`
      : sql``
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<RawRow>(sql`${SELECT_ROW}
      WHERE r.register = ANY(${sql.param([...query.registers])}::text[])
        AND e.street_key = ${query.streetKey}
        AND e.house_key = ANY(${sql.param([...query.houseKeys])}::text[])
        ${narrowing}
      ORDER BY e.municipality_code, e.postcode, e.address_id
      LIMIT ${MAX_MATCHES}`)
  )
  return rows.map(rowOf)
}

export async function findByAddressId(organizationId: string, register: string, addressId: string): Promise<RegisterRow | null> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<RawRow>(sql`${SELECT_ROW}
      WHERE r.register = ${register} AND e.address_id = ${addressId}
      LIMIT 1`)
  )
  return rows[0] ? rowOf(rows[0]) : null
}

export const MAX_PREFIX_ROWS = 200
const MAX_PLACE_ROWS = 400

export interface StreetRow {
  release: ActiveRelease
  streetKey: string
  postcode: string
  municipalityCode: string
  streetName: string
  municipalityName: string
  localityName: string | null
  placeKeys: string[]
  addressCount: number
}

interface RawStreet extends Record<string, unknown> {
  release_id: string
  register: string
  reference_date: string | Date
  attribution: string
  street_key: string
  postcode: string
  municipality_code: string
  street_name: string
  municipality_name: string
  locality_name: string | null
  place_keys: string[]
  address_count: number | string
}

export interface PrefixQuery {
  releaseIds: readonly string[]
  streetPrefix: string
  postcode: string | null
  placePrefixes: readonly string[] | null
  loosely?: boolean
}

function placeFilter(keys: SQL, prefixes: readonly string[] | null) {
  if (!prefixes || prefixes.length === 0) return sql``
  const patterns = prefixes.map((prefix) => `${prefix}%`)
  return sql`AND EXISTS (SELECT 1 FROM unnest(${keys}) AS k WHERE k LIKE ANY(${sql.param(patterns)}::text[]))`
}

function heard(key: SQL): SQL {
  return soundReplacements().reduce((spoken, [spelled, sound]) => sql`replace(${spoken}, ${spelled}, ${sound})`, key)
}

function near(key: SQL, typed: string, narrowed: boolean): SQL {
  const alike = sql`${heard(key)} LIKE ANY(${sql.param(nearSpellings(typed))}::text[])`
  return narrowed ? alike : sql`${key} LIKE ${`${typed[0]}%`} AND ${alike}`
}

async function streetsWhere(organizationId: string, query: Omit<PrefixQuery, 'streetPrefix'>, street: SQL, first: SQL): Promise<StreetRow[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<RawStreet>(sql`
      SELECT s.release_id, r.register, r.reference_date, r.attribution, s.street_key, s.postcode, s.municipality_code,
        s.street_name, s.municipality_name, s.locality_name, s.place_keys, s.address_count
      FROM address_register_streets s
      JOIN address_register_releases r ON r.id = s.release_id AND r.status = 'active'
      WHERE s.release_id = ANY(${sql.param([...query.releaseIds])}::uuid[])
        AND ${street}
        ${query.postcode ? sql`AND s.postcode = ${query.postcode}` : sql``}
        ${placeFilter(sql`s.place_keys`, query.placePrefixes)}
      ORDER BY ${first} s.address_count DESC, s.street_key
      LIMIT ${MAX_PREFIX_ROWS}`)
  )
  return rows.map((raw) => ({
    release: { id: raw.release_id, register: raw.register, referenceDate: isoDate(raw.reference_date), attribution: raw.attribution },
    streetKey: raw.street_key,
    postcode: raw.postcode,
    municipalityCode: raw.municipality_code,
    streetName: raw.street_name,
    municipalityName: raw.municipality_name,
    localityName: raw.locality_name,
    placeKeys: [...(raw.place_keys ?? [])],
    addressCount: Number(raw.address_count),
  }))
}

export async function findStreetsByPrefix(organizationId: string, query: PrefixQuery): Promise<StreetRow[]> {
  if (query.releaseIds.length === 0 || !query.streetPrefix) return []
  if (!query.loosely)
    return streetsWhere(organizationId, query, sql`s.street_key LIKE ${`${query.streetPrefix}%`}`, sql`(s.street_key = ${query.streetPrefix}) DESC,`)
  if (nearSpellings(query.streetPrefix).length === 0) return []
  const narrowed = Boolean(query.postcode || query.placePrefixes?.length)
  const sound = soundOf(query.streetPrefix)
  return streetsWhere(organizationId, query, near(sql`s.street_key`, query.streetPrefix, narrowed), sql`(${heard(sql`s.street_key`)} = ${sound}) DESC,`)
}

export async function findStreetsIn(organizationId: string, query: Omit<PrefixQuery, 'streetPrefix' | 'loosely'>): Promise<StreetRow[]> {
  if (query.releaseIds.length === 0 || !(query.postcode || query.placePrefixes?.length)) return []
  return streetsWhere(organizationId, query, sql`true`, sql``)
}

export interface PlaceQuery {
  releaseIds: readonly string[]
  key: string | null
  postcode: string | null
  loosely?: boolean
}

export type PlaceRow = Pick<StreetRow, 'release' | 'postcode' | 'municipalityCode' | 'municipalityName' | 'localityName' | 'addressCount'>

export async function findPlaces(organizationId: string, query: PlaceQuery): Promise<PlaceRow[]> {
  if (query.releaseIds.length === 0 || !(query.key || query.postcode)) return []
  if (query.key && query.loosely && nearSpellings(query.key).length === 0) return []
  const named = query.key
    ? sql`AND EXISTS (SELECT 1 FROM unnest(s.place_keys) AS k WHERE ${query.loosely ? near(sql`k`, query.key, false) : sql`k LIKE ${`${query.key}%`}`})`
    : sql``
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<RawStreet>(sql`
      SELECT s.release_id, r.register, r.reference_date, r.attribution, s.postcode, s.municipality_code, s.municipality_name, s.locality_name,
        sum(s.address_count) AS address_count
      FROM address_register_streets s
      JOIN address_register_releases r ON r.id = s.release_id AND r.status = 'active'
      WHERE s.release_id = ANY(${sql.param([...query.releaseIds])}::uuid[])
        ${query.postcode ? sql`AND s.postcode = ${query.postcode}` : sql``}
        ${named}
      GROUP BY s.release_id, r.register, r.reference_date, r.attribution, s.postcode, s.municipality_code, s.municipality_name, s.locality_name
      ORDER BY sum(s.address_count) DESC, s.postcode
      LIMIT ${MAX_PLACE_ROWS}`)
  )
  return rows.map((raw) => ({
    release: { id: raw.release_id, register: raw.register, referenceDate: isoDate(raw.reference_date), attribution: raw.attribution },
    postcode: raw.postcode,
    municipalityCode: raw.municipality_code,
    municipalityName: raw.municipality_name,
    localityName: raw.locality_name,
    addressCount: Number(raw.address_count),
  }))
}

export async function findAddressesByPrefix(organizationId: string, query: PrefixQuery & { housePrefix: string }): Promise<RegisterRow[]> {
  if (query.releaseIds.length === 0 || !query.streetPrefix || !query.housePrefix) return []
  const rows = await withTenant({ organizationId }, () =>
    getDb().execute<RawRow>(sql`${SELECT_ROW}
      WHERE e.release_id = ANY(${sql.param([...query.releaseIds])}::uuid[])
        AND e.street_key LIKE ${`${query.streetPrefix}%`}
        AND e.house_key LIKE ${`${query.housePrefix}%`}
        ${query.postcode ? sql`AND e.postcode = ${query.postcode}` : sql``}
        ${placeFilter(sql`e.place_keys`, query.placePrefixes)}
      ORDER BY (e.street_key = ${query.streetPrefix}) DESC, (e.house_key = ${query.housePrefix}) DESC, length(e.house_key), e.house_key
      LIMIT ${MAX_PREFIX_ROWS}`)
  )
  return rows.map(rowOf)
}
