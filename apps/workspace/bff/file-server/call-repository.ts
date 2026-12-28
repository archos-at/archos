import 'server-only'
import { and, asc, count, eq, gt, inArray, isNull, lt, notInArray, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import {
  fileServerAnswers,
  fileServerCallFiles,
  fileServerCalls,
  fileServerCodes,
  fileServerKeeps,
  fileServers,
  type FileServer,
  type FileServerCall,
  type FileServerCallFile,
} from '@/lib/db/schema/file-servers'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { isConnected } from './server-repository'
import type { CallError, FileServerTool } from './wire'

type Office = Pick<FileServer, 'organizationId'>

export interface NewCall {
  serverId: string
  askedBy: string
  tool: FileServerTool
  arguments: Record<string, unknown>
  deadlineAt: Date
  /** `upload` arrives from the server, `download` is a file of the workspace the server fetches. */
  files?: readonly ({ index: number; direction: 'upload' } | { index: number; direction: 'download'; fileId: string; size: number })[]
}

const callsOf = ({ organizationId }: Office) => eq(fileServerCalls.organizationId, organizationId)
const callOf = (server: FileServer, callId: string) => and(callsOf(server), eq(fileServerCalls.serverId, server.id), eq(fileServerCalls.id, callId))

export async function insertCall(office: Office, { files = [], ...call }: NewCall, mostWaiting: { perPerson: number; perServer: number }): Promise<string | 'too_many' | 'no_server'> {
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
        .select({ all: count(), own: sql<number>`count(*) FILTER (WHERE ${fileServerCalls.askedBy} = ${call.askedBy})` })
        .from(fileServerCalls)
        .where(and(callsOf(office), eq(fileServerCalls.serverId, call.serverId), eq(fileServerCalls.status, 'queued'), gt(fileServerCalls.deadlineAt, new Date())))
      if (Number(waiting.all) >= mostWaiting.perServer || Number(waiting.own) >= mostWaiting.perPerson) return 'too_many' as const
      const [{ id }] = await tx
        .insert(fileServerCalls)
        .values({ organizationId, ...call })
        .returning({ id: fileServerCalls.id })
      if (files.length > 0) await tx.insert(fileServerCallFiles).values(files.map((file) => ({ organizationId, callId: id, ...file })))
      return id
    })
  )
}

export async function claimCalls(server: FileServer, free: number, now: Date): Promise<FileServerCall[]> {
  if (free < 1) return []
  const claimed = await withTenant({ organizationId: server.organizationId }, () => {
    const db = getDb()
    // As a subquery the planner may run the lock again for every row, and hand out more than asked for.
    const next = db.$with('next').as(
      db
      .select({ id: fileServerCalls.id })
      .from(fileServerCalls)
      .where(and(callsOf(server), eq(fileServerCalls.serverId, server.id), eq(fileServerCalls.status, 'queued'), gt(fileServerCalls.deadlineAt, now)))
      .orderBy(asc(fileServerCalls.createdAt), asc(fileServerCalls.id))
      .limit(free)
      .for('update', { skipLocked: true })
    )
    return db.with(next).update(fileServerCalls).set({ status: 'running', startedAt: now }).where(inArray(fileServerCalls.id, db.select({ id: next.id }).from(next))).returning()
  })
  return claimed.sort((one, other) => one.createdAt.getTime() - other.createdAt.getTime())
}

/** Nobody took the answer that carried these: they wait again. */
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

/** Calls this server took and no longer knows of: its program was restarted. */
export async function failForgotten(server: FileServer, workingOn: readonly string[], startedBefore: Date, error: CallError, now: Date): Promise<string[]> {
  const rows = await withTenant({ organizationId: server.organizationId }, () =>
    getDb()
      .update(fileServerCalls)
      .set({ status: 'failed', finishedAt: now, error })
      .where(
        and(
          callsOf(server),
          eq(fileServerCalls.serverId, server.id),
          eq(fileServerCalls.status, 'running'),
          lt(fileServerCalls.startedAt, startedBefore),
          workingOn.length > 0 ? notInArray(fileServerCalls.id, [...workingOn]) : undefined
        )
      )
      .returning({ id: fileServerCalls.id })
  )
  return rows.map(({ id }) => id)
}

export async function runningCall(server: FileServer, callId: string): Promise<FileServerCall | null> {
  const [row] = await withTenant({ organizationId: server.organizationId }, () =>
    getDb().select().from(fileServerCalls).where(and(callOf(server, callId), eq(fileServerCalls.status, 'running')))
  )
  return row ?? null
}

/** `away`: the server stopped answering with this call still open. */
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
  error: CallError | null
  content: string | null
  files: FileServerCallFile[]
}

/** Whoever asked takes the call with everything it carries; nothing of it stays. Null when it is gone. */
export async function takeCall({ organizationId }: Office, callId: string): Promise<TakenCall | null> {
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const own = and(eq(fileServerCalls.id, callId), eq(fileServerCalls.organizationId, organizationId))
      const [call] = await tx.select({ error: fileServerCalls.error }).from(fileServerCalls).where(own).for('update')
      if (!call) return null
      const [answer] = await tx.select({ content: fileServerAnswers.content }).from(fileServerAnswers).where(and(eq(fileServerAnswers.callId, callId), eq(fileServerAnswers.organizationId, organizationId)))
      const files = await tx.select().from(fileServerCallFiles).where(and(eq(fileServerCallFiles.callId, callId), eq(fileServerCallFiles.organizationId, organizationId))).orderBy(asc(fileServerCallFiles.index))
      await tx.delete(fileServerCalls).where(own)
      return { error: call.error, content: answer?.content ?? null, files }
    })
  )
}

export async function openCallsOf({ organizationId }: Office, serverId: string): Promise<string[]> {
  const rows = await withTenant({ organizationId }, () =>
    getDb().select({ id: fileServerCalls.id }).from(fileServerCalls).where(and(eq(fileServerCalls.organizationId, organizationId), eq(fileServerCalls.serverId, serverId)))
  )
  return rows.map(({ id }) => id)
}

const fileOfCall = (server: FileServer, callId: string, index: number) =>
  and(eq(fileServerCallFiles.organizationId, server.organizationId), eq(fileServerCallFiles.callId, callId), eq(fileServerCallFiles.index, index))

export async function filesOfCall(server: FileServer, callId: string): Promise<FileServerCallFile[]> {
  return withTenant({ organizationId: server.organizationId }, () =>
    getDb()
      .select()
      .from(fileServerCallFiles)
      .where(and(eq(fileServerCallFiles.organizationId, server.organizationId), eq(fileServerCallFiles.callId, callId)))
  )
}

/** False when the call was taken back meanwhile, or this file came already. */
export async function attachFile(server: FileServer, callId: string, index: number, file: Pick<FileServerCallFile, 'fileId' | 'size' | 'sha256'>): Promise<boolean> {
  const rows = await withTenant({ organizationId: server.organizationId }, () =>
    getDb()
      .update(fileServerCallFiles)
      .set({ ...file, refused: null })
      .where(and(fileOfCall(server, callId, index), eq(fileServerCallFiles.direction, 'upload'), isNull(fileServerCallFiles.fileId)))
      .returning({ index: fileServerCallFiles.index })
  )
  return rows.length > 0
}

export async function noteRefused(server: FileServer, callId: string, index: number, refused: NonNullable<FileServerCallFile['refused']>): Promise<void> {
  await withTenant({ organizationId: server.organizationId }, () => getDb().update(fileServerCallFiles).set({ refused }).where(and(fileOfCall(server, callId, index), isNull(fileServerCallFiles.fileId))))
}

const LATE_MS = 2 * 60_000
const TAKEN_WITHIN_MS = 5 * 60_000

/** What nobody will come back for: whoever asked lost their replica, or a code or a hold ran out. Files of a call are staged uploads, which their own sweep forgets. */
export async function sweepAbandoned(now: Date): Promise<void> {
  await withPlatformAccess('file server sweep: deletes calls whose asker is gone, codes and holds past their time, of every office; nothing of them is read', async () => {
    const db = getDb()
    await db.delete(fileServerCalls).where(
      or(
        lt(fileServerCalls.deadlineAt, new Date(now.getTime() - LATE_MS)),
        lt(fileServerCalls.finishedAt, new Date(now.getTime() - TAKEN_WITHIN_MS))
      )
    )
    await db.delete(fileServerCodes).where(lt(fileServerCodes.expiresAt, now))
    await db.delete(fileServerKeeps).where(lt(fileServerKeeps.heldUntil, now))
  })
}
