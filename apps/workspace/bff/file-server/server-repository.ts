import 'server-only'
import { and, asc, eq, gt, isNotNull, ne, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { fileServerCodes, fileServers, type FileServer } from '@/lib/db/schema/file-servers'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import type { MintedToken } from '@/lib/selector-token/token'
import { folded, freeName } from './mount'
import { FILE_SERVER_LIMITS, type ConnectRequest, type SyncRequest } from './wire'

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

export async function insertCode(organizationId: string, createdBy: string, codeHash: string, expiresAt: Date): Promise<void> {
  await withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.delete(fileServerCodes).where(and(eq(fileServerCodes.organizationId, organizationId), eq(fileServerCodes.createdBy, createdBy)))
      await tx.insert(fileServerCodes).values({ codeHash, organizationId, createdBy, expiresAt })
    })
  )
}

const openCode = (organizationId: string, codeHash: string, now: Date) =>
  and(eq(fileServerCodes.codeHash, codeHash), eq(fileServerCodes.organizationId, organizationId), gt(fileServerCodes.expiresAt, now))

export async function whoMadeCode(organizationId: string, codeHash: string, now: Date): Promise<string | null> {
  const [row] = await withTenant({ organizationId }, () => getDb().select({ createdBy: fileServerCodes.createdBy }).from(fileServerCodes).where(openCode(organizationId, codeHash, now)))
  return row?.createdBy ?? null
}

export const dropCodes = (organizationId: string, createdBy: string): Promise<unknown> =>
  withTenant({ organizationId }, () => getDb().delete(fileServerCodes).where(and(eq(fileServerCodes.organizationId, organizationId), eq(fileServerCodes.createdBy, createdBy))))

const lockServers = (tx: DbTransaction, organizationId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`file_servers:${organizationId}`}, 0))`)

/** The code goes and the server is there, or neither. Of two callers with one code, one finds it. */
export async function exchangeCode(organizationId: string, codeHash: string, minted: MintedToken, arriving: ConnectRequest, now: Date): Promise<FileServer | null> {
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await lockServers(tx, organizationId)
      const [code] = await tx.delete(fileServerCodes).where(openCode(organizationId, codeHash, now)).returning()
      if (!code) return null
      const { machine: machineId, name, platform, version, folders } = arriving
      const others = await tx.select({ name: fileServers.name }).from(fileServers).where(and(eq(fileServers.organizationId, organizationId), ne(fileServers.machineId, machineId)))
      const connection = {
        name: freeName(name, new Set(others.map((other) => folded(other.name)))),
        platform,
        version,
        folders,
        reading: null,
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
      return server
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

export async function recordSync(server: FileServer, { version, folders, reading }: SyncRequest, now: Date): Promise<FileServer | null> {
  const [row] = await withTenant({ organizationId: server.organizationId }, () =>
    getDb().update(fileServers).set({ version, folders, reading, lastSeenAt: now }).where(thisConnection(server)).returning()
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
