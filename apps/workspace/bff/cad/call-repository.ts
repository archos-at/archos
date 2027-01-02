import 'server-only'
import { type SQL, and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lt, notInArray, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { cadCalls, cadChanges, cadDevices, cadInstances, type CadCall, type CadDevice } from '@/lib/db/schema/cad'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import { awaitsDecision } from './change-repository'
import type { CadOwner } from './live'
import type { CadTrail } from './take-back-wire'
import {
  cadAppliedSchema,
  cadZonesSchema,
  type CadCallError,
  type CadCallKind,
  type CadCallPurpose,
  type CadChangeOutcome,
  type CadChangeRow,
  type CadResult,
  type CadWorkDone,
  type CadZonesDone,
} from './wire'

const callsOf = (owner: CadOwner) => and(eq(cadCalls.organizationId, owner.organizationId), eq(cadCalls.userId, owner.userId))
const ownerOf = (device: Pick<CadDevice, 'organizationId' | 'userId'>): CadOwner => ({
  organizationId: device.organizationId,
  userId: device.userId,
})
const FINISHED: CadCall['status'][] = ['completed', 'failed']

const lockQueue = (tx: DbTransaction, deviceId: string) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`cad_calls:${deviceId}`}, 0))`)

export interface NewCall {
  deviceId: string
  instanceId: string
  kind: CadCallKind
  input: unknown
  personWaits: boolean
  purpose: CadCallPurpose | null
  leftOutRows?: CadChangeRow[]
  deadlineAt: Date
}

const LIVE_REVERT = ['applying', 'applied'] as const

async function isTakenBack(tx: DbTransaction, owner: CadOwner, changeId: string): Promise<boolean> {
  await tx.select({ id: cadChanges.id }).from(cadChanges).where(eq(cadChanges.id, changeId)).for('update')
  const live = await tx
    .select({ id: cadChanges.id })
    .from(cadChanges)
    .where(and(eq(cadChanges.revertOf, changeId), eq(cadChanges.userId, owner.userId), inArray(cadChanges.status, [...LIVE_REVERT])))
  return live.length > 0
}

/** A change's own row turns to `applying` with its call, so no second apply of it can be asked for. */
export async function insertCall(owner: CadOwner, { leftOutRows = [], ...call }: NewCall, maxWaiting: number): Promise<CadCall | 'too_many' | 'change_taken' | 'no_device'> {
  return withTenant(owner, () =>
    getDb().transaction(async (tx) => {
      await lockQueue(tx, call.deviceId)
      const [device] = await tx.select({ id: cadDevices.id }).from(cadDevices).where(eq(cadDevices.id, call.deviceId))
      if (!device) return 'no_device' as const
      const [waiting] = await tx
        .select({ n: count() })
        .from(cadCalls)
        .where(and(callsOf(owner), eq(cadCalls.deviceId, call.deviceId), eq(cadCalls.status, 'queued'), gt(cadCalls.deadlineAt, new Date())))
      if (!call.personWaits && Number(waiting?.n ?? 0) >= maxWaiting) return 'too_many' as const
      if (call.purpose?.use === 'change') {
        if (call.purpose.revertOf && (await isTakenBack(tx, owner, call.purpose.revertOf))) return 'change_taken' as const
        const taken = await tx
          .update(cadChanges)
          .set({ status: 'applying', decidedAt: new Date(), outcome: null, leftOutRows })
          .where(and(eq(cadChanges.id, call.purpose.changeId), eq(cadChanges.userId, owner.userId), awaitsDecision()))
          .returning({ id: cadChanges.id })
        if (taken.length === 0) return 'change_taken' as const
      }
      const [row] = await tx
        .insert(cadCalls)
        .values({ ...owner, ...call })
        .returning()
      return row
    })
  )
}

export async function claimNextCall(device: CadDevice, now: Date): Promise<CadCall | null> {
  const owner = ownerOf(device)
  const [row] = await withTenant(owner, () => {
    const db = getDb()
    const open = db
      .select({ id: cadInstances.id })
      .from(cadInstances)
      .where(and(eq(cadInstances.organizationId, owner.organizationId), eq(cadInstances.userId, owner.userId), eq(cadInstances.deviceId, device.id)))
    const next = db
      .select({ id: cadCalls.id })
      .from(cadCalls)
      .where(
        and(
          callsOf(owner),
          eq(cadCalls.deviceId, device.id),
          eq(cadCalls.status, 'queued'),
          gt(cadCalls.deadlineAt, now),
          inArray(cadCalls.instanceId, open)
        )
      )
      .orderBy(desc(cadCalls.personWaits), asc(cadCalls.createdAt), asc(cadCalls.id))
      .limit(1)
      .for('update', { skipLocked: true })
    return db.update(cadCalls).set({ status: 'running', startedAt: now }).where(eq(cadCalls.id, next)).returning()
  })
  return row ?? null
}

export async function returnUndelivered(device: CadDevice, callId: string): Promise<void> {
  const owner = ownerOf(device)
  await withTenant(owner, () =>
    getDb()
      .update(cadCalls)
      .set({ status: 'queued', startedAt: null })
      .where(and(callsOf(owner), eq(cadCalls.id, callId), eq(cadCalls.status, 'running')))
  )
}

const applyingChange = (owner: CadOwner, changeId: string) =>
  and(eq(cadChanges.id, changeId), eq(cadChanges.userId, owner.userId), eq(cadChanges.status, 'applying'))

const reopened = (now: Date, outcome: CadChangeOutcome) => ({
  status: sql`CASE WHEN ${cadChanges.revertOf} IS NULL THEN 'previewed' ELSE 'refused' END`,
  decidedAt: sql`CASE WHEN ${cadChanges.revertOf} IS NULL THEN NULL ELSE ${cadChanges.decidedAt} END`,
  finishedAt: sql`CASE WHEN ${cadChanges.revertOf} IS NULL THEN NULL ELSE ${now.toISOString()}::timestamptz END`,
  leftOutRows: [],
  outcome,
})
const NOT_REACHED: CadChangeOutcome = {
  error: { code: 'unavailable', message: 'The CAD program did not take the change. Nothing was changed.', changed: 'none' },
}
const TRY_AGAIN_ERRORS: readonly CadCallError['code'][] = ['unavailable', 'drawing', 'timeout', 'archicad']
const mayTryAgain = (error: CadCallError): boolean => error.changed === 'none' && TRY_AGAIN_ERRORS.includes(error.code)

interface Settled {
  outcome: CadChangeOutcome
  trail?: CadTrail
}

async function settleChange(tx: DbTransaction, owner: CadOwner, changeId: string, instanceId: string, result: CadResult, now: Date): Promise<Settled> {
  const applied = result.outcome === 'completed' ? cadAppliedSchema.safeParse(result.result) : null
  const error: CadCallError | null =
    result.outcome === 'failed'
      ? result.error
      : applied?.success
        ? null
        : { code: 'internal', message: 'The answer about the change could not be read.', changed: 'unknown' }
  if (error && mayTryAgain(error)) {
    await tx.update(cadChanges).set(reopened(now, { error })).where(applyingChange(owner, changeId))
    return { outcome: { error } }
  }
  const { changes: rows = [], takeBack = 'not', stays, trail, ...measured } = applied?.success ? applied.data : {}
  const outcome: CadChangeOutcome = error ? { error } : measured
  await tx
    .update(cadChanges)
    .set({
      status: error === null || error.changed === 'all' ? 'applied' : error.changed === 'none' ? 'refused' : 'unknown',
      outcome,
      ...(rows.length > 0 ? { changes: rows } : {}),
      takeBack,
      stays,
      trail: trail ? { ...trail, appliedIn: instanceId } : null,
      finishedAt: now,
    })
    .where(applyingChange(owner, changeId))
  return { outcome, trail }
}

const ZONES_MS = 60_000
type ChangePurpose = Extract<CadCallPurpose, { changeId: string }>

/** Beside the person's clicks: an undo pressed meanwhile must not go before what still belongs to the change. */
async function letZonesFollow(tx: DbTransaction, call: CadCall, purpose: ChangePurpose, { outcome, trail }: Settled, now: Date): Promise<void> {
  const { organizationId, userId, deviceId, instanceId } = call
  await tx.insert(cadCalls).values({
    organizationId,
    userId,
    deviceId,
    instanceId,
    kind: 'zones',
    personWaits: true,
    input: { zones: (outcome.outdatedZones ?? []).map(({ guid }) => guid), ...(trail ? { trail } : {}) },
    purpose: { ...purpose, use: 'zones' },
    deadlineAt: new Date(now.getTime() + ZONES_MS),
  })
}

async function settleZones(tx: DbTransaction, owner: CadOwner, changeId: string, done: CadZonesDone | null, instanceId?: string): Promise<void> {
  const { trail, ...zones } = done ?? {}
  const change = and(eq(cadChanges.id, changeId), eq(cadChanges.organizationId, owner.organizationId), eq(cadChanges.userId, owner.userId))
  const [row] = await tx.select({ outcome: cadChanges.outcome }).from(cadChanges).where(change).for('update')
  if (!row?.outcome?.zonesFollow) return
  await tx.update(cadChanges).set({ outcome: { ...row.outcome, ...zones, zonesFollow: false }, ...(trail ? { trail: { ...trail, appliedIn: instanceId } } : {}) }).where(change)
}

const zonesOf = (result: CadResult): CadZonesDone | null =>
  result.outcome === 'completed' ? (cadZonesSchema.safeParse(result.result).data ?? null) : null

export async function finishCall(device: CadDevice, callId: string, result: CadResult, now: Date): Promise<CadCall | null> {
  const owner = ownerOf(device)
  return withTenant(owner, () =>
    getDb().transaction(async (tx) => {
      const [row] = await tx
        .update(cadCalls)
        .set({
          status: result.outcome,
          finishedAt: now,
          ...(result.outcome === 'completed' ? { result: result.result } : { error: result.error }),
        })
        .where(and(callsOf(owner), eq(cadCalls.id, callId), eq(cadCalls.deviceId, device.id), eq(cadCalls.status, 'running')))
        .returning()
      if (row?.purpose?.use === 'change') {
        const settled = await settleChange(tx, owner, row.purpose.changeId, row.instanceId, result, now)
        if (settled.outcome.zonesFollow) await letZonesFollow(tx, row, row.purpose, settled, now)
      }
      if (row?.purpose?.use === 'zones') {
        await settleZones(tx, owner, row.purpose.changeId, zonesOf(result), row.instanceId)
        await tx.delete(cadCalls).where(and(callsOf(owner), eq(cadCalls.id, callId)))
      }
      return row ?? null
    })
  )
}

/** Calls this machine took and no longer knows of: it was restarted. A write that may have run is `unknown`, never run again. */
export async function failForgottenCalls(device: CadDevice, workingOn: string[], startedBefore: Date, now: Date): Promise<CadCall[]> {
  const owner = ownerOf(device)
  const forgotten = await withTenant(owner, () =>
    getDb()
      .select({ id: cadCalls.id, kind: cadCalls.kind })
      .from(cadCalls)
      .where(
        and(
          callsOf(owner),
          eq(cadCalls.deviceId, device.id),
          eq(cadCalls.status, 'running'),
          lt(cadCalls.startedAt, startedBefore),
          notInArray(cadCalls.id, workingOn)
        )
      )
  )
  const finished = await Promise.all(forgotten.map(({ id, kind }) => finishCall(device, id, { outcome: 'failed', error: lostError(kind) }, now)))
  return finished.filter((call): call is CadCall => call !== null)
}

const lostError = (kind: string): CadCallError => ({
  code: 'unavailable',
  message: 'The connection to the machine broke while it worked on this.',
  changed: kind === 'apply' || kind === 'undo' ? 'unknown' : 'none',
})

export async function attachFile(device: CadDevice, callId: string, file: { fileId: string; fileBytes: number }): Promise<boolean> {
  const owner = ownerOf(device)
  const rows = await withTenant(owner, () =>
    getDb()
      .update(cadCalls)
      .set(file)
      .where(
        and(
          callsOf(owner),
          eq(cadCalls.id, callId),
          eq(cadCalls.deviceId, device.id),
          eq(cadCalls.kind, 'publish'),
          eq(cadCalls.status, 'running'),
          sql`${cadCalls.fileId} IS NULL`
        )
      )
      .returning({ id: cadCalls.id })
  )
  return rows.length > 0
}

export async function saveWork(owner: CadOwner, callId: string, work: CadWorkDone, fileGone: boolean): Promise<void> {
  await withTenant(owner, () =>
    getDb()
      .update(cadCalls)
      .set({ work, ...(fileGone ? { fileId: null, fileBytes: null } : {}) })
      .where(and(callsOf(owner), eq(cadCalls.id, callId)))
  )
}

export async function findCall(owner: CadOwner, callId: string): Promise<CadCall | null> {
  const [row] = await withTenant(owner, () => getDb().select().from(cadCalls).where(and(callsOf(owner), eq(cadCalls.id, callId))).limit(1))
  return row ?? null
}

export async function dropCall(owner: CadOwner, callId: string): Promise<void> {
  await withTenant(owner, () => getDb().delete(cadCalls).where(and(callsOf(owner), eq(cadCalls.id, callId), isNull(cadCalls.purpose))))
}

export async function takeFinishedCall(owner: CadOwner, callId: string): Promise<CadCall | null> {
  const [row] = await withTenant(owner, () =>
    getDb().delete(cadCalls).where(and(callsOf(owner), eq(cadCalls.id, callId), inArray(cadCalls.status, FINISHED))).returning()
  )
  return row ?? null
}

export async function withdrawQueuedCall(owner: CadOwner, callId: string): Promise<CadCall | null> {
  return withTenant(owner, () =>
    getDb().transaction(async (tx) => {
      const [row] = await tx.delete(cadCalls).where(and(callsOf(owner), eq(cadCalls.id, callId), eq(cadCalls.status, 'queued'))).returning()
      if (row?.purpose?.use === 'change') {
        await tx
          .update(cadChanges)
          .set(reopened(new Date(), NOT_REACHED))
          .where(applyingChange(owner, row.purpose.changeId))
      }
      return row ?? null
    })
  )
}

const LATE_MS = 2 * 60_000
const SETTLES_WITHIN_MS = 10 * 60_000
const KEPT_MS = 60 * 60_000

const abandonedAt = (now: Date) =>
  or(
    isNull(cadCalls.deviceId),
    lt(cadCalls.createdAt, new Date(now.getTime() - KEPT_MS)),
    and(eq(cadCalls.status, 'queued'), lt(cadCalls.deadlineAt, now)),
    and(eq(cadCalls.status, 'running'), lt(cadCalls.deadlineAt, new Date(now.getTime() - LATE_MS))),
    and(isNull(cadCalls.work), lt(cadCalls.finishedAt, new Date(now.getTime() - SETTLES_WITHIN_MS)))
  )

export interface Released {
  changes: { changeId: string; projectId: string }[]
  files: { callId: string; fileId: string }[]
}

export const changesOfPurpose = ({ changeId, projectId, revertOf }: ChangePurpose): Released['changes'] =>
  [changeId, revertOf].flatMap((id) => (id ? [{ changeId: id, projectId }] : []))

async function release(tx: DbTransaction, owner: CadOwner, which: SQL | undefined, now: Date): Promise<Released> {
  const gone = await tx.delete(cadCalls).where(and(callsOf(owner), which, isNull(cadCalls.fileId))).returning()
  const holding = await tx
    .select({ callId: cadCalls.id, fileId: cadCalls.fileId })
    .from(cadCalls)
    .where(and(callsOf(owner), which, isNotNull(cadCalls.fileId)))
  const changes: Released['changes'] = []
  for (const { purpose, status } of gone) {
    if (purpose?.use === 'zones') {
      await settleZones(tx, owner, purpose.changeId, null)
      changes.push(...changesOfPurpose(purpose))
    }
    if (purpose?.use !== 'change') continue
    const settled =
      status === 'queued'
        ? reopened(now, NOT_REACHED)
        : ({ status: 'unknown', finishedAt: now, outcome: { error: lostError('apply') } } as const)
    const moved = await tx
      .update(cadChanges)
      .set(settled)
      .where(applyingChange(owner, purpose.changeId))
      .returning({ id: cadChanges.id })
    if (moved.length > 0) changes.push(...changesOfPurpose(purpose))
  }
  return { changes, files: holding.flatMap(({ callId, fileId }) => (fileId ? [{ callId, fileId }] : [])) }
}

export const releaseAbandoned = (owner: CadOwner, now: Date): Promise<Released> =>
  withTenant(owner, () => getDb().transaction((tx) => release(tx, owner, abandonedAt(now), now)))

/** Null when there is no such machine. A call still holding a file stays, without its machine, until the file is gone. */
export async function removeDeviceWithCalls(owner: CadOwner, deviceId: string, now: Date): Promise<(Released & { device: CadDevice }) | null> {
  return withTenant(owner, () =>
    getDb().transaction(async (tx) => {
      await lockQueue(tx, deviceId)
      const released = await release(tx, owner, eq(cadCalls.deviceId, deviceId), now)
      const removed = await tx
        .delete(cadDevices)
        .where(and(eq(cadDevices.organizationId, owner.organizationId), eq(cadDevices.userId, owner.userId), eq(cadDevices.id, deviceId)))
        .returning()
      return removed[0] ? { ...released, device: removed[0] } : null
    })
  )
}

export async function forgetCallsWithFiles(owner: CadOwner, callIds: readonly string[]): Promise<void> {
  if (callIds.length === 0) return
  await withTenant(owner, () => getDb().delete(cadCalls).where(and(callsOf(owner), inArray(cadCalls.id, [...callIds]))))
}

export async function ownersWithAbandonedCalls(now: Date, limit: number): Promise<CadOwner[]> {
  return withPlatformAccess('cad sweep: lists whose calls nobody finished; each is released as that person', () =>
    getDb()
      .selectDistinct({ organizationId: cadCalls.organizationId, userId: cadCalls.userId })
      .from(cadCalls)
      .where(abandonedAt(now))
      .limit(limit)
  )
}
