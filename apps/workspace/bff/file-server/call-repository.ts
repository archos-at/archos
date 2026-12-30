import 'server-only'
import { and, eq, gt, inArray, isNull, lt, ne, notInArray, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import {
  fileServerAnswers,
  fileServerCalls,
  fileServerCodes,
  fileServerKeeps,
  fileServers,
  type FileServer,
  type FileServerCall,
} from '@/lib/db/schema/file-servers'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { forgetOldKeepRuns } from './keep-runs/repository'
import { isConnected } from './server-repository'
import type { CallError, FileServerTool } from './wire'

type Office = Pick<FileServer, 'organizationId'>

export interface NewCall {
  serverId: string
  askedBy: string
  questionId: string
  tool: FileServerTool
  arguments: Record<string, unknown>
  deadlineAt: Date
  file?: { fileId: string; size: number }
}

const callsOf = ({ organizationId }: Office) => eq(fileServerCalls.organizationId, organizationId)
const callOf = (server: FileServer, callId: string) => and(callsOf(server), eq(fileServerCalls.serverId, server.id), eq(fileServerCalls.id, callId))

const questions = sql<number>`count(DISTINCT ${fileServerCalls.questionId})`

export async function insertCall(office: Office, { file, ...call }: NewCall, mostWaiting: { perPerson: number; perServer: number }): Promise<string | 'too_many' | 'no_server'> {
  const { organizationId } = office
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const [server] = await tx
        .select({ id: fileServers.id })
        .from(fileServers)
        .where(and(eq(fileServers.id, call.serverId), eq(fileServers.organizationId, organizationId)))
        .for('key share')
      if (!server) return 'no_server' as const
      const [waiting] = await tx
        .select({ all: questions, own: sql<number>`${questions} FILTER (WHERE ${fileServerCalls.askedBy} = ${call.askedBy})` })
        .from(fileServerCalls)
        .where(and(callsOf(office), eq(fileServerCalls.serverId, call.serverId), eq(fileServerCalls.status, 'queued'), ne(fileServerCalls.questionId, call.questionId), gt(fileServerCalls.deadlineAt, new Date())))
      if (Number(waiting.all) >= mostWaiting.perServer || Number(waiting.own) >= mostWaiting.perPerson) return 'too_many' as const
      const [{ id }] = await tx
        .insert(fileServerCalls)
        .values({ organizationId, ...call, fileId: file?.fileId, fileSize: file?.size })
        .returning({ id: fileServerCalls.id })
      return id
    })
  )
}

const RUNNING_WHILE_OTHERS_WAIT = 2

/** People take turns: everybody's first call before anybody's second. */
export async function claimCalls(server: FileServer, free: number, now: Date): Promise<FileServerCall[]> {
  if (free < 1) return []
  const { id, organizationId } = server
  const live = sql`organization_id = ${organizationId} AND server_id = ${id} AND deadline_at > ${now.toISOString()}::timestamptz`
  const claimed = await withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const next = await tx.execute<{ id: string }>(sql`
        WITH running AS (
          SELECT asked_by, count(*) AS calls FROM file_server_calls WHERE status = 'running' AND ${live} GROUP BY asked_by
        ), waiting AS (
          SELECT id, asked_by, row_number() OVER (PARTITION BY asked_by ORDER BY created_at, id) + coalesce(running.calls, 0) AS turn
          FROM file_server_calls LEFT JOIN running USING (asked_by)
          WHERE status = 'queued' AND ${live}
        )
        SELECT call.id
        FROM file_server_calls AS call JOIN waiting USING (id)
        WHERE call.status = 'queued'
          AND (waiting.turn <= ${RUNNING_WHILE_OTHERS_WAIT} OR NOT EXISTS (SELECT 1 FROM waiting AS other WHERE other.asked_by <> waiting.asked_by))
        ORDER BY waiting.turn, call.created_at, call.id
        LIMIT ${free}
        FOR UPDATE OF call SKIP LOCKED`)
      if (next.length === 0) return []
      return tx.update(fileServerCalls).set({ status: 'running', startedAt: now }).where(and(callsOf(server), inArray(fileServerCalls.id, next.map((call) => call.id)))).returning()
    })
  )
  return claimed.sort((one, other) => one.createdAt.getTime() - other.createdAt.getTime())
}

export async function returnUndelivered(server: FileServer, callIds: readonly string[]): Promise<void> {
  await withTenant({ organizationId: server.organizationId }, () =>
    getDb()
      .update(fileServerCalls)
      .set({ status: 'queued', startedAt: null })
      .where(and(callsOf(server), eq(fileServerCalls.serverId, server.id), inArray(fileServerCalls.id, [...callIds]), eq(fileServerCalls.status, 'running')))
  )
}

export type Finish = { outcome: 'completed'; content: string } | { outcome: 'failed'; error: CallError }

export async function finishCall(server: FileServer, callId: string, finish: Finish, now: Date): Promise<boolean> {
  return withTenant({ organizationId: server.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(fileServerCalls)
        .set({ status: finish.outcome, finishedAt: now, error: finish.outcome === 'failed' ? finish.error : null })
        .where(and(callOf(server, callId), eq(fileServerCalls.status, 'running')))
        .returning({ id: fileServerCalls.id })
      if (row && finish.outcome === 'completed') await tx.insert(fileServerAnswers).values({ callId, organizationId: server.organizationId, content: finish.content })
      return row !== undefined
    })
  )
}

export interface LostCalls {
  failed: string[]
  leftFiles: string[]
}

/** Calls this server was given and does not know of. One that only reads is given once more. */
export async function settleLost(server: FileServer, workingOn: readonly string[], now: Date, errorOf: (tool: FileServerTool) => CallError): Promise<LostCalls> {
  return withTenant({ organizationId: server.organizationId }, () =>
    getDb().transaction(async (tx) => {
      const lost = await tx
        .select()
        .from(fileServerCalls)
        .where(
          and(
            callsOf(server),
            eq(fileServerCalls.serverId, server.id),
            eq(fileServerCalls.status, 'running'),
            lt(fileServerCalls.startedAt, now),
            workingOn.length > 0 ? notInArray(fileServerCalls.id, [...workingOn]) : undefined
          )
        )
        .for('update')
      const again = lost.filter(({ tool, givenAgain }) => tool !== 'save' && !givenAgain)
      const failed = lost.filter((call) => !again.includes(call))
      if (again.length > 0) {
        await tx
          .update(fileServerCalls)
          .set({ status: 'queued', startedAt: null, givenAgain: true, fileId: null, fileSize: null, fileSha256: null, fileRefused: null })
          .where(and(callsOf(server), inArray(fileServerCalls.id, again.map(({ id }) => id))))
      }
      for (const { id, tool } of failed) await tx.update(fileServerCalls).set({ status: 'failed', finishedAt: now, error: errorOf(tool) }).where(callOf(server, id))
      return { failed: failed.map(({ id }) => id), leftFiles: again.flatMap(({ fileId }) => fileId ?? []) }
    })
  )
}

export async function runningCall(server: FileServer, callId: string): Promise<FileServerCall | null> {
  const [row] = await withTenant({ organizationId: server.organizationId }, () =>
    getDb().select().from(fileServerCalls).where(and(callOf(server, callId), eq(fileServerCalls.status, 'running')))
  )
  return row ?? null
}

export async function standingOf({ organizationId }: Office, callId: string, now: Date): Promise<'open' | 'finished' | 'away' | 'gone'> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ status: fileServerCalls.status, credentialSelector: fileServers.credentialSelector, lastSeenAt: fileServers.lastSeenAt })
      .from(fileServerCalls)
      .innerJoin(fileServers, eq(fileServers.id, fileServerCalls.serverId))
      .where(and(eq(fileServerCalls.id, callId), eq(fileServerCalls.organizationId, organizationId)))
  )
  if (!row) return 'gone'
  if (row.status === 'completed' || row.status === 'failed') return 'finished'
  return isConnected(row, now) ? 'open' : 'away'
}

export interface TakenCall {
  call: FileServerCall
  content: string | null
}

export async function takeCall({ organizationId }: Office, callId: string): Promise<TakenCall | null> {
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const own = and(eq(fileServerCalls.id, callId), eq(fileServerCalls.organizationId, organizationId))
      const [call] = await tx.select().from(fileServerCalls).where(own).for('update')
      if (!call) return null
      const [answer] = await tx.select({ content: fileServerAnswers.content }).from(fileServerAnswers).where(and(eq(fileServerAnswers.callId, callId), eq(fileServerAnswers.organizationId, organizationId)))
      await tx.delete(fileServerCalls).where(own)
      return { call, content: answer?.content ?? null }
    })
  )
}

export async function abandonedAmong({ organizationId }: Office, workingOn: readonly string[]): Promise<string[]> {
  if (workingOn.length === 0) return []
  const rows = await withTenant({ organizationId }, () =>
    getDb().select({ id: fileServerCalls.id }).from(fileServerCalls).where(and(eq(fileServerCalls.organizationId, organizationId), inArray(fileServerCalls.id, [...workingOn])))
  )
  const waitedFor = new Set(rows.map(({ id }) => id))
  return workingOn.filter((id) => !waitedFor.has(id))
}

export async function openCallsOf({ organizationId }: Office, serverId: string): Promise<string[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().select({ id: fileServerCalls.id }).from(fileServerCalls).where(and(eq(fileServerCalls.organizationId, organizationId), eq(fileServerCalls.serverId, serverId)))
  )
  return rows.map(({ id }) => id)
}

const awaitsFile = (server: FileServer, callId: string) => and(callOf(server, callId), eq(fileServerCalls.status, 'running'), eq(fileServerCalls.tool, 'send'), isNull(fileServerCalls.fileId))

export async function attachFile(server: FileServer, callId: string, { fileId, size, sha256 }: { fileId: string; size: number; sha256: string }): Promise<boolean> {
  const rows = await withTenant({ organizationId: server.organizationId }, () =>
    getDb().update(fileServerCalls).set({ fileId, fileSize: size, fileSha256: sha256, fileRefused: null }).where(awaitsFile(server, callId)).returning({ id: fileServerCalls.id })
  )
  return rows.length > 0
}

export async function noteRefused(server: FileServer, callId: string, fileRefused: NonNullable<FileServerCall['fileRefused']>): Promise<void> {
  await withTenant({ organizationId: server.organizationId }, () => getDb().update(fileServerCalls).set({ fileRefused }).where(awaitsFile(server, callId)))
}

const LATE_MS = 2 * 60_000
const TAKEN_WITHIN_MS = 5 * 60_000

/** What nobody will come back for: whoever asked lost their replica, or a code or a hold ran out. Files of a call are staged uploads, which their own sweep forgets. */
export async function sweepAbandoned(now: Date): Promise<void> {
  await withPlatformAccess('file server sweep: deletes calls whose asker is gone, codes and holds past their time, and lists of what was copied a week ago, of every office; nothing of them is read', async () => {
    const db = getDb()
    await db.delete(fileServerCalls).where(
      or(
        lt(fileServerCalls.deadlineAt, new Date(now.getTime() - LATE_MS)),
        lt(fileServerCalls.finishedAt, new Date(now.getTime() - TAKEN_WITHIN_MS))
      )
    )
    await db.delete(fileServerCodes).where(lt(fileServerCodes.expiresAt, now))
    await db.delete(fileServerKeeps).where(lt(fileServerKeeps.heldUntil, now))
    await forgetOldKeepRuns()
  })
}
