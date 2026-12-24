import 'server-only'
import { and, asc, count, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { connectorAccounts, connectorIcons, connectors, type ConnectorAccountRow, type ConnectorRow, type NewConnectorRow } from '@/lib/db/schema/connectors'
import type { ConnectorIcon } from './icon'
import type { ConnectorAccountStatus } from './vocabulary'
import { connectorIconPath } from './icon-path'

export interface Person {
  organizationId: string
  userId: string
}

export interface Connection {
  connector: ConnectorRow
  account: ConnectorAccountRow | null
  icon: { lookedAt: Date; version: string | null; namedByServer: boolean } | null
}

export const MAX_CONNECTORS_LISTED = 200

/** A personal connector rests while the office does not allow them. */
export const isPaused = ({ ownerUserId }: Pick<ConnectorRow, 'ownerUserId'>, membersMayAdd: boolean): boolean =>
  ownerUserId !== null && !membersMayAdd

export const iconPathOf = (connectorId: string, version: string | null | undefined): string | null =>
  version ? connectorIconPath(connectorId, version) : null

const visibleTo = (person: Person) =>
  and(
    eq(connectors.organizationId, person.organizationId),
    or(isNull(connectors.ownerUserId), eq(connectors.ownerUserId, person.userId)),
  )

export const accountOf = (person: Person) =>
  and(eq(connectorAccounts.organizationId, person.organizationId), eq(connectorAccounts.userId, person.userId))

export async function selectConnections(person: Person, connectorId?: string): Promise<Connection[]> {
  return getDb()
    .select({
      connector: connectors,
      account: connectorAccounts,
      icon: { lookedAt: connectorIcons.lookedAt, version: connectorIcons.version, namedByServer: connectorIcons.namedByServer },
    })
    .from(connectors)
    .leftJoin(connectorAccounts, and(eq(connectorAccounts.connectorId, connectors.id), accountOf(person)))
    .leftJoin(connectorIcons, eq(connectorIcons.connectorId, connectors.id))
    .where(and(visibleTo(person), connectorId ? eq(connectors.id, connectorId) : undefined))
    .orderBy(asc(connectors.name), asc(connectors.id))
    .limit(MAX_CONNECTORS_LISTED)
}

export interface ConnectorStanding {
  id: string
  name: string
  ownerUserId: string | null
  status: ConnectorAccountStatus | null
  iconVersion: string | null
}

export async function selectStandings(person: Person): Promise<ConnectorStanding[]> {
  return getDb()
    .select({
      id: connectors.id,
      name: connectors.name,
      ownerUserId: connectors.ownerUserId,
      status: connectorAccounts.status,
      iconVersion: connectorIcons.version,
    })
    .from(connectors)
    .leftJoin(connectorAccounts, and(eq(connectorAccounts.connectorId, connectors.id), accountOf(person)))
    .leftJoin(connectorIcons, eq(connectorIcons.connectorId, connectors.id))
    .where(visibleTo(person))
    .orderBy(asc(connectors.name), asc(connectors.id))
    .limit(MAX_CONNECTORS_LISTED)
}

export async function countConnectors({ organizationId, userId }: Person, forOffice: boolean): Promise<number> {
  const [row] = await getDb()
    .select({ many: count() })
    .from(connectors)
    .where(and(eq(connectors.organizationId, organizationId), forOffice ? isNull(connectors.ownerUserId) : eq(connectors.ownerUserId, userId)))
  return row?.many ?? 0
}

export async function selectConnectorsAt(person: Person, urls: readonly string[]): Promise<Map<string, string>> {
  if (urls.length === 0) return new Map()
  const rows = await getDb()
    .selectDistinctOn([connectors.url], { id: connectors.id, url: connectors.url })
    .from(connectors)
    .where(and(visibleTo(person), inArray(connectors.url, [...urls])))
    .orderBy(asc(connectors.url), sql`${connectors.ownerUserId} asc nulls last`)
  return new Map(rows.map(({ id, url }) => [url, id]))
}

export async function insertConnector(values: NewConnectorRow): Promise<ConnectorRow | null> {
  const [row] = await getDb().insert(connectors).values(values).onConflictDoNothing().returning()
  return row ?? null
}

export async function changeOwnConnector(
  { organizationId, userId }: Person,
  connectorId: string,
  change: Pick<ConnectorRow, 'name' | 'signIn' | 'clientId' | 'sealedClientSecret'>,
): Promise<void> {
  await getDb()
    .update(connectors)
    .set({ ...change, updatedAt: new Date() })
    .where(and(eq(connectors.organizationId, organizationId), eq(connectors.ownerUserId, userId), eq(connectors.id, connectorId)))
}

export async function deleteConnector(person: Person, connectorId: string): Promise<boolean> {
  const gone = await getDb()
    .delete(connectors)
    .where(and(visibleTo(person), eq(connectors.id, connectorId)))
    .returning({ id: connectors.id })
  return gone.length > 0
}

/** Null notes that the service has none, so nobody looks again right away. */
export async function saveIcon({ organizationId }: Person, connectorId: string, icon: ConnectorIcon | null): Promise<void> {
  const found = icon && { image: icon.image, type: icon.type, version: icon.version, namedByServer: icon.namedByServer }
  await getDb()
    .insert(connectorIcons)
    .values({ connectorId, organizationId, ...found })
    .onConflictDoUpdate({
      target: connectorIcons.connectorId,
      set: { ...found, lookedAt: new Date() },
      setWhere: eq(connectorIcons.organizationId, organizationId),
    })
}

export async function selectIcon(person: Person, connectorId: string): Promise<{ image: Uint8Array; type: string } | null> {
  const [row] = await getDb()
    .select({ image: connectorIcons.image, type: connectorIcons.type })
    .from(connectorIcons)
    .innerJoin(connectors, eq(connectors.id, connectorIcons.connectorId))
    .where(and(visibleTo(person), eq(connectorIcons.organizationId, person.organizationId), eq(connectorIcons.connectorId, connectorId)))
    .limit(1)
  return row?.image && row.type ? { image: row.image, type: row.type } : null
}
