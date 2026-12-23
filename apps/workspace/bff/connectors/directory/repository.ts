import 'server-only'
import { and, asc, eq, getTableColumns, inArray, isNotNull, or, sql, type SQL } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import { refusesTheValues } from '@/lib/db/errors'
import {
  connectorDirectoryEntries as entries,
  connectorDirectoryIcons as icons,
  connectorDirectoryReading as reading,
  type ConnectorDirectoryEntryRow,
  type ConnectorDirectoryReadingRow,
} from '@/lib/db/schema/connector-directory'
import type { ConnectorIcon, ServerIdentity } from '../icon'
import { orderInDomain, type Listing, type RegistryChange } from './listing'
import { nameOfDomain, searchVector, type Wanted } from './words'

export const MAX_PER_DOMAIN = 3

export interface Page {
  readonly offset: number
  readonly limit: number
}

type FoundEntry = Pick<ConnectorDirectoryEntryRow, 'id' | 'title' | 'description' | 'domain' | 'url' | 'signIn'> & { iconVersion: string | null }

/** What a service goes by. A stranger's registry name is a stranger's text, so the domain stands in for it. */
const serviceId = sql<string>`case when ${entries.publisherProven} then ${entries.id} else ${entries.domain} end`

const isListed = sql`(${entries.publisherProven} or ${entries.popularity} is not null)`

const itsPicture = and(eq(icons.entryId, entries.id), eq(icons.domain, entries.domain))

const shown = {
  id: serviceId,
  title: entries.title,
  description: entries.description,
  domain: entries.domain,
  url: entries.url,
  signIn: entries.signIn,
  iconVersion: icons.version,
}

function selectFirstOfEach(place: PgColumn, listed: SQL, { offset, limit }: Page): Promise<FoundEntry[]> {
  const firstOfEach = getDb()
    .selectDistinctOn([place], { id: entries.id, place: sql`${place}`.as('place') })
    .from(entries)
    .where(listed)
    .orderBy(asc(place), asc(entries.orderInDomain))
    .offset(offset)
    .limit(limit)
    .as('first_of_each')
  return getDb()
    .select(shown)
    .from(firstOfEach)
    .innerJoin(entries, eq(entries.id, firstOfEach.id))
    .leftJoin(icons, itsPicture)
    .orderBy(asc(firstOfEach.place))
}

/** One entry a domain: a rank belongs to one domain alone, so it stands for it. */
export const selectBestKnown = (page: Page): Promise<FoundEntry[]> => selectFirstOfEach(entries.popularity, isNotNull(entries.popularity), page)

export const selectByDomain = (page: Page): Promise<FoundEntry[]> => selectFirstOfEach(entries.domain, eq(entries.publisherProven, true), page)

export async function selectMatching({ domains, label, words }: Wanted, { offset, limit }: Page): Promise<FoundEntry[]> {
  const isTyped = inArray(entries.domain, [...domains])
  const isNamed = eq(entries.label, label)
  const db = getDb()
  const matching = db.$with('matching').as(
    db
      .select({
        id: entries.id,
        publisherProven: entries.publisherProven,
        orderInDomain: entries.orderInDomain,
        domain: entries.domain,
        popularity: entries.popularity,
        fit: sql<number>`case when ${isTyped} then 0 when ${isNamed} then 1 when ${entries.words} @@ ${words.named}::tsquery then 2 else 3 end`.as('fit'),
      })
      .from(entries)
      .where(and(isListed, or(sql`${entries.words} @@ ${words.anywhere}::tsquery`, isTyped, isNamed))),
  )
  const placed = db.$with('placed').as(
    db
      .select({
        id: matching.id,
        publisherProven: matching.publisherProven,
        orderInDomain: matching.orderInDomain,
        popularity: matching.popularity,
        fit: matching.fit,
        place: sql<number>`row_number() over (partition by ${matching.domain} order by ${matching.fit}, ${matching.orderInDomain})`.as('place'),
      })
      .from(matching),
  )
  const order = [asc(placed.fit), sql`${placed.popularity} asc nulls last`, asc(placed.orderInDomain)]
  const page = db.$with('page').as(
    db
      .select({ id: placed.id, orderInDomain: placed.orderInDomain, popularity: placed.popularity, fit: placed.fit })
      .from(placed)
      .where(sql`${placed.place} <= case when ${placed.publisherProven} then ${MAX_PER_DOMAIN}::int else 1 end`)
      .orderBy(...order)
      .offset(offset)
      .limit(limit),
  )
  return db
    .with(matching, placed, page)
    .select(shown)
    .from(page)
    .innerJoin(entries, eq(entries.id, page.id))
    .leftJoin(icons, itsPicture)
    .orderBy(asc(page.fit), sql`${page.popularity} asc nulls last`, asc(page.orderInDomain))
}

const valuesOf = ({ id, publisherProven, title, description, domain, label, url, signIn, websiteUrl, icons: pictures }: Listing) => ({
  id,
  publisherProven,
  title,
  description,
  domain,
  label,
  url,
  signIn,
  websiteUrl,
  icons: pictures,
  orderInDomain: orderInDomain({ publisherProven, id, domain, url }),
  words: searchVector([title, nameOfDomain(domain)], description),
  popularity: sql<number | null>`(select min(known.popularity) from ${entries} known where known.domain = ${domain})`,
})

const given = (column: { name: string }): SQL => sql`excluded.${sql.identifier(column.name)}`

type RefusedIds = string[]

async function storeListings(listings: readonly Listing[]): Promise<RefusedIds> {
  if (listings.length === 0) return []
  const { id: _id, ...told } = getTableColumns(entries)
  try {
    await forgetReplacedPictures(listings)
    await getDb()
      .insert(entries)
      .values(listings.map(valuesOf))
      .onConflictDoUpdate({
        target: entries.id,
        set: Object.fromEntries(Object.entries(told).map(([key, column]) => [key, given(column)])),
      })
    return []
  } catch (error) {
    if (!refusesTheValues(error)) throw error
    if (listings.length === 1) return listings.map(({ id }) => id)
  }
  const refused: RefusedIds = []
  for (const listing of listings) refused.push(...(await storeListings([listing])))
  return refused
}

async function forgetReplacedPictures(listings: readonly Listing[]): Promise<void> {
  const told = JSON.stringify(listings.map(({ id, websiteUrl, icons: named }) => ({ id, website: websiteUrl, named })))
  await getDb().execute(sql`
    delete from ${icons} using ${entries}, jsonb_to_recordset(${told}::jsonb) as told (id text, website text, named jsonb)
    where ${icons.entryId} = ${entries.id} and ${entries.id} = told.id
      and (${entries.websiteUrl}, ${entries.icons}) is distinct from (told.website, told.named)`)
}

export async function storeChanges(changes: readonly RegistryChange[]): Promise<RefusedIds> {
  const latest = [...new Map(changes.map((change) => [change.id, change.listing])).entries()]
  const gone = latest.filter(([, listing]) => listing === null).map(([id]) => id)
  if (gone.length > 0) await getDb().delete(entries).where(inArray(entries.id, gone))
  return storeListings(latest.flatMap(([, listing]) => listing ?? []))
}

export async function selectDomains(): Promise<Set<string>> {
  const rows = await getDb().selectDistinct({ domain: entries.domain }).from(entries)
  return new Set(rows.map(({ domain }) => domain))
}

export async function storeRanking(ranks: ReadonlyMap<string, number>): Promise<void> {
  await getDb().execute(sql`
    update ${entries} set popularity = ranked.rank
    from (
      select known.id, ranks.rank
      from ${entries} known
      left join unnest(${sql.param([...ranks.keys()])}::text[], ${sql.param([...ranks.values()])}::int[]) as ranks (domain, rank)
        on ranks.domain = known.domain
    ) ranked
    where ranked.id = ${entries.id} and ${entries.popularity} is distinct from ranked.rank`)
}

export type ReadingState = Omit<ConnectorDirectoryReadingRow, 'id'>

const NOTHING_READ: ReadingState = {
  cursor: null,
  passStartedAt: null,
  passFinishedAt: null,
  changesReadUntil: null,
  listingRules: null,
  rankingTriedAt: null,
  rankingReadAt: null,
}

export async function selectReading(): Promise<ReadingState> {
  const [row] = await getDb().select().from(reading).limit(1)
  return row ?? NOTHING_READ
}

export async function saveReading(progress: Partial<ReadingState>): Promise<void> {
  await getDb().insert(reading).values(progress).onConflictDoUpdate({ target: reading.id, set: progress })
}

export type EntryAtDomain = Pick<ConnectorDirectoryEntryRow, 'id' | 'domain' | 'url'>

export interface KnownIcon {
  readonly entry: EntryAtDomain
  readonly server: ServerIdentity
  readonly lookedAt: Date | null
  readonly picture: { image: Uint8Array; type: string } | null
}

export async function selectDirectoryIcon(service: string): Promise<KnownIcon | null> {
  const [row] = await getDb()
    .select({
      goesBy: serviceId,
      entry: { id: entries.id, domain: entries.domain, url: entries.url },
      websiteUrl: entries.websiteUrl,
      named: entries.icons,
      image: icons.image,
      type: icons.type,
      lookedAt: icons.lookedAt,
    })
    .from(entries)
    .leftJoin(icons, itsPicture)
    .where(and(isListed, or(eq(entries.id, service), eq(entries.domain, service))))
    .orderBy(asc(entries.orderInDomain))
    .limit(1)
  if (row?.goesBy !== service) return null
  const { entry, websiteUrl, named, image, type, lookedAt } = row
  return { entry, server: { icons: named, websiteUrl: websiteUrl ?? undefined }, lookedAt, picture: image && type ? { image, type } : null }
}

/** Null notes that the service has none, so nobody looks again right away. */
export async function saveDirectoryIcon({ id, domain }: EntryAtDomain, icon: ConnectorIcon | null): Promise<void> {
  const found = icon && { image: icon.image, type: icon.type, version: icon.version, namedByServer: icon.namedByServer }
  await getDb()
    .insert(icons)
    .values({ entryId: id, domain, ...found })
    .onConflictDoUpdate({ target: [icons.entryId, icons.domain], set: { ...found, lookedAt: new Date() } })
}
