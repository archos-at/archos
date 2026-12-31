import 'server-only'
import { and, asc, eq, getTableColumns, gt, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { fileServerCodes, fileServerLinks, fileServers, type FileServer } from '@/lib/db/schema/file-servers'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import type { MintedToken } from '@/lib/selector-token/token'
import { folded, freeName } from './mount'
import { FILE_SERVER_LIMITS, type ConnectRequest, type ReportedUpdate, type SyncRequest } from './wire'

type Serving = Pick<FileServer, 'credentialSelector' | 'lastSeenAt'>

const liveSince = (now: Date): Date => new Date(now.getTime() - FILE_SERVER_LIMITS.liveSeconds * 1000)
export const isConnected = ({ credentialSelector, lastSeenAt }: Serving, now: Date): boolean => credentialSelector !== null && lastSeenAt > liveSince(now)

const NO_SESSION = 'file server entry: a program has no session, so its credential names the office'

/** The two reads past the tenant: whose code and whose token this is. Everything after runs inside that office. */
export async function officeOfCode(codeHash: string): Promise<string | null> {
  const rows = await withPlatformAccess(NO_SESSION, () => getDb().execute<{ office: string | null }>(sql`SELECT file_server_code_organization(${codeHash}) AS office`))
  return rows[0]?.office ?? null
}
export async function officeOfSelector(selector: string): Promise<string | null> {
  const rows = await withPlatformAccess(NO_SESSION, () => getDb().execute<{ office: string | null }>(sql`SELECT file_server_organization(${selector}) AS office`))
  return rows[0]?.office ?? null
}

/** A person has as many open ones as they made: each downloaded program and each link carries its own. */
export async function insertCode(organizationId: string, createdBy: string, codeHash: string, createdAt: Date, expiresAt: Date): Promise<void> {
  await withTenant({ organizationId }, () => getDb().insert(fileServerCodes).values({ codeHash, organizationId, createdBy, createdAt, expiresAt }))
}

const isLink = sql<boolean>`${fileServerCodes.expiresAt} - ${fileServerCodes.createdAt} > interval '1 day'`

export type MadeCode = Pick<typeof fileServerCodes.$inferSelect, 'createdBy' | 'expiresAt'>
const madeCode = { createdBy: fileServerCodes.createdBy, expiresAt: fileServerCodes.expiresAt }

export const openLinks = (organizationId: string, now: Date): Promise<(MadeCode & { id: string })[]> =>
  withTenant({ organizationId }, () =>
    getDb()
      .select({ id: fileServerCodes.codeHash, ...madeCode })
      .from(fileServerCodes)
      .where(and(eq(fileServerCodes.organizationId, organizationId), gt(fileServerCodes.expiresAt, now), isNull(fileServerCodes.usedAt), isLink))
      .orderBy(asc(fileServerCodes.expiresAt), asc(fileServerCodes.codeHash))
  )

export async function deleteLinkToConnect(organizationId: string, id: string, now: Date): Promise<boolean> {
  const rows = await withTenant({ organizationId }, () => getDb().delete(fileServerCodes).where(and(openCode(organizationId, id, now), isLink)).returning(madeCode))
  return rows.length > 0
}

const thisCode = (organizationId: string, codeHash: string) => and(eq(fileServerCodes.codeHash, codeHash), eq(fileServerCodes.organizationId, organizationId))
const openCode = (organizationId: string, codeHash: string, now: Date) => and(thisCode(organizationId, codeHash), isNull(fileServerCodes.usedAt), gt(fileServerCodes.expiresAt, now))

export async function findOpenCode(organizationId: string, codeHash: string, now: Date): Promise<MadeCode | null> {
  const [row] = await withTenant({ organizationId }, () => getDb().select(madeCode).from(fileServerCodes).where(openCode(organizationId, codeHash, now)))
  return row ?? null
}

export async function isUsedCode(organizationId: string, codeHash: string): Promise<boolean> {
  const rows = await withTenant({ organizationId }, () => getDb().select(madeCode).from(fileServerCodes).where(and(thisCode(organizationId, codeHash), isNotNull(fileServerCodes.usedAt))))
  return rows.length > 0
}

const lockServers = (tx: DbTransaction, organizationId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`file_servers:${organizationId}`}, 0))`)

async function reviveEndedServerOfSameName(tx: DbTransaction, organizationId: string, { machine: machineId, name, platform }: ConnectRequest): Promise<void> {
  const servers = await tx.select().from(fileServers).where(eq(fileServers.organizationId, organizationId))
  if (servers.some((server) => server.machineId === machineId)) return
  const ended = servers.find((server) => server.credentialSelector === null && server.platform === platform && folded(server.name) === folded(name))
  if (!ended) return
  await tx.update(fileServers).set({ machineId }).where(and(eq(fileServers.id, ended.id), eq(fileServers.organizationId, organizationId)))
  await tx.update(fileServerLinks).set({ folderId: null }).where(and(eq(fileServerLinks.serverId, ended.id), eq(fileServerLinks.organizationId, organizationId)))
}

/** The code is used up and the server is there, or neither. Of two callers with one code, one finds it. */
export async function exchangeCode(organizationId: string, codeHash: string, minted: MintedToken, arriving: ConnectRequest, now: Date): Promise<{ server: FileServer; byLink: boolean } | null> {
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await lockServers(tx, organizationId)
      const [code] = await tx.update(fileServerCodes).set({ usedAt: now }).where(openCode(organizationId, codeHash, now)).returning({ ...getTableColumns(fileServerCodes), byLink: isLink })
      if (!code) return null
      const { machine: machineId, name, platform, version, folders } = arriving
      await reviveEndedServerOfSameName(tx, organizationId, arriving)
      const others = await tx.select({ name: fileServers.name }).from(fileServers).where(and(eq(fileServers.organizationId, organizationId), ne(fileServers.machineId, machineId)))
      const connection = {
        name: freeName(name, new Set(others.map((other) => folded(other.name)))),
        platform,
        version,
        folders,
        reading: null,
        reportedUpdate: null,
        credentialSelector: minted.selector,
        credentialHash: minted.hash,
        connectedBy: code.createdBy,
        connectedAt: now,
        lastSeenAt: now,
      }
      const [server] = await tx
        .insert(fileServers)
        .values({ organizationId, machineId, ...connection })
        .onConflictDoUpdate({ target: [fileServers.organizationId, fileServers.machineId], set: connection })
        .returning()
      return { server, byLink: code.byLink }
    })
  )
}

export async function findServerBySelector(organizationId: string, selector: string): Promise<FileServer | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb().select().from(fileServers).where(and(eq(fileServers.organizationId, organizationId), eq(fileServers.credentialSelector, selector)))
  )
  return row ?? null
}

export async function findServer(organizationId: string, serverId: string): Promise<FileServer | null> {
  const [row] = await withTenant({ organizationId }, () => getDb().select().from(fileServers).where(and(eq(fileServers.organizationId, organizationId), eq(fileServers.id, serverId))))
  return row ?? null
}

export const listServers = (organizationId: string): Promise<FileServer[]> =>
  withTenant({ organizationId }, () => getDb().select().from(fileServers).where(eq(fileServers.organizationId, organizationId)).orderBy(asc(fileServers.name), asc(fileServers.id)))

const thisConnection = (server: FileServer) =>
  and(
    eq(fileServers.id, server.id),
    eq(fileServers.organizationId, server.organizationId),
    server.credentialSelector === null ? sql`false` : eq(fileServers.credentialSelector, server.credentialSelector)
  )

export async function stillConnected(server: FileServer): Promise<boolean> {
  const rows = await withTenant({ organizationId: server.organizationId }, () => getDb().select({ id: fileServers.id }).from(fileServers).where(thisConnection(server)))
  return rows.length > 0
}

export async function recordSync(server: FileServer, { version, folders, reading }: SyncRequest, update: ReportedUpdate | null, now: Date): Promise<FileServer | null> {
  const [row] = await withTenant({ organizationId: server.organizationId }, () =>
    getDb().update(fileServers).set({ version, folders, reading, reportedUpdate: update, lastSeenAt: now }).where(thisConnection(server)).returning()
  )
  return row ?? null
}

export async function signOff(server: FileServer): Promise<boolean> {
  const rows = await withTenant({ organizationId: server.organizationId }, () =>
    getDb()
      .update(fileServers)
      .set({ credentialSelector: null, credentialHash: null })
      .where(and(thisConnection(server), isNotNull(fileServers.credentialSelector)))
      .returning({ id: fileServers.id })
  )
  return rows.length > 0
}

export async function deleteServer(organizationId: string, serverId: string): Promise<FileServer | null> {
  const [row] = await withTenant({ organizationId }, () => getDb().delete(fileServers).where(and(eq(fileServers.id, serverId), eq(fileServers.organizationId, organizationId))).returning())
  return row ?? null
}
