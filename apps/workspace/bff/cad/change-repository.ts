import 'server-only'
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { cadChanges, cadChecks, type CadChange, type CadCheck } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import { countedTitle } from './change-title'
import type { CadOwner } from './live'
import type { CadPicture } from './picture'
import type { CadCaution } from './caution-wire'
import type { CadChangeInput, CadChangeOutcome, CadChangeRow, CadCheckReport, CadLeftOut, CadOutdatedZone, CadTakeBack, CadUnrehearsed } from './wire'

const RECENT_CHANGES = 20
const CHANGES_REMEMBERED = 50

const ownedBy = (owner: CadOwner) => and(eq(cadChanges.organizationId, owner.organizationId), eq(cadChanges.userId, owner.userId))
const changesOf = (owner: CadOwner, projectId: string) => and(ownedBy(owner), eq(cadChanges.projectId, projectId))

export const awaitsDecision = () =>
  and(eq(cadChanges.status, 'previewed'), isNull(cadChanges.supersededBy), isNull(cadChanges.dismissedAt), isNull(cadChanges.withdrawnAt))

export interface NewChange {
  projectId: string
  projectKey: string
  cadProjectName: string
  input: CadChangeInput
  basis: string
  changes: CadChangeRow[]
  picture?: CadPicture | null
  rehearsed?: boolean
  unrehearsed?: CadUnrehearsed[]
  outdatedZones?: CadOutdatedZone[]
  undoSteps?: CadChangeInput['steps'] | null
  reason?: string | null
  cautions?: CadCaution[]
  leftOut?: CadLeftOut[]
  conversationId?: string | null
  revertOf?: string
  takeBack?: CadTakeBack
  stays?: string[]
}

async function supersede(tx: DbTransaction, owner: CadOwner, by: CadChange, replaces: readonly string[]): Promise<string[]> {
  if (replaces.length === 0) return []
  const replaced = await tx
    .update(cadChanges)
    .set({ supersededBy: by.id })
    .where(and(changesOf(owner, by.projectId), inArray(cadChanges.id, [...replaces]), isNull(cadChanges.revertOf), awaitsDecision()))
    .returning({ id: cadChanges.id })
  return replaced.map(({ id }) => id)
}

export async function insertChange(owner: CadOwner, change: NewChange, replaces: readonly string[] = []): Promise<{ change: CadChange; superseded: string[] }> {
  return withTenant(owner, () =>
    getDb().transaction(async (tx) => {
      const [row] = await tx
        .insert(cadChanges)
        .values({ ...owner, ...change, title: countedTitle(change.input.title, change.changes) })
        .returning()
      return { change: row, superseded: await supersede(tx, owner, row, replaces) }
    })
  )
}

export async function findChange(owner: CadOwner, projectId: string, changeId: string): Promise<CadChange | null> {
  const [row] = await withTenant(owner, () =>
    getDb().select().from(cadChanges).where(and(changesOf(owner, projectId), eq(cadChanges.id, changeId))).limit(1)
  )
  return row ?? null
}

export async function findChanges(owner: CadOwner, projectId: string, changeIds: readonly string[]): Promise<CadChange[]> {
  if (changeIds.length === 0) return []
  return withTenant(owner, () => getDb().select().from(cadChanges).where(and(changesOf(owner, projectId), inArray(cadChanges.id, [...changeIds]))))
}

/** A preview of this conversation that still waits and would do exactly the same to the model as it stands. */
export async function findOpenChange(owner: CadOwner, projectId: string, conversationId: string, basis: string): Promise<CadChange | null> {
  const isSame = and(eq(cadChanges.conversationId, conversationId), eq(cadChanges.basis, basis), isNull(cadChanges.revertOf), isNull(cadChanges.outcome))
  const [row] = await withTenant(owner, () =>
    getDb().select().from(cadChanges).where(and(changesOf(owner, projectId), isSame, awaitsDecision())).orderBy(desc(cadChanges.createdAt)).limit(1)
  )
  return row ?? null
}

export async function listRecentChanges(owner: CadOwner, projectId: string): Promise<CadChange[]> {
  return withTenant(owner, () =>
    getDb().select().from(cadChanges).where(changesOf(owner, projectId)).orderBy(desc(cadChanges.createdAt), desc(cadChanges.id)).limit(RECENT_CHANGES)
  )
}

export async function takenOutOfEachChange(owner: CadOwner, projectId: string, projectKey: string): Promise<CadChangeRow[][]> {
  const applied = and(eq(cadChanges.projectKey, projectKey), eq(cadChanges.status, 'applied'), isNull(cadChanges.revertOf))
  const rows = await withTenant(owner, () =>
    getDb()
      .select({ takenOut: cadChanges.leftOutRows })
      .from(cadChanges)
      .where(and(changesOf(owner, projectId), applied, sql`jsonb_array_length(${cadChanges.leftOutRows}) > 0`))
      .orderBy(desc(cadChanges.createdAt), desc(cadChanges.id))
      .limit(CHANGES_REMEMBERED)
  )
  return rows.map(({ takenOut }) => takenOut)
}

export async function listConversationChanges(owner: CadOwner, conversationId: string, limit: number): Promise<CadChange[]> {
  return withTenant(owner, () =>
    getDb()
      .select()
      .from(cadChanges)
      .where(and(ownedBy(owner), eq(cadChanges.conversationId, conversationId), isNull(cadChanges.revertOf)))
      .orderBy(desc(cadChanges.createdAt), desc(cadChanges.id))
      .limit(limit)
  )
}

const STANDS: readonly CadChange['status'][] = ['applying', 'applied']
export const standsAsRevert = (revert: CadChange | undefined): revert is CadChange => revert !== undefined && STANDS.includes(revert.status)

/** The attempt to take each change back that counts: the one that is running or done, else the latest. */
export async function latestReverts(owner: CadOwner, changeIds: readonly string[]): Promise<Map<string, CadChange>> {
  if (changeIds.length === 0) return new Map()
  const rows = await withTenant(owner, () =>
    getDb()
      .select()
      .from(cadChanges)
      .where(and(ownedBy(owner), inArray(cadChanges.revertOf, [...changeIds])))
      .orderBy(asc(cadChanges.createdAt), asc(cadChanges.id))
  )
  const counting = new Map<string, CadChange>()
  for (const row of rows) {
    const changeId = row.revertOf ?? ''
    if (!standsAsRevert(counting.get(changeId))) counting.set(changeId, row)
  }
  return counting
}

/** Settles a change no call was sent for, and leaves one that was decided meanwhile as it is. */
export async function settleUnsent(
  owner: CadOwner,
  changeId: string,
  settled: { status: 'applied' | 'refused' | 'unknown'; outcome: CadChangeOutcome; leftOutRows?: CadChangeRow[] }
): Promise<void> {
  const now = new Date()
  await withTenant(owner, () =>
    getDb()
      .update(cadChanges)
      .set({ ...settled, decidedAt: now, finishedAt: now })
      .where(and(ownedBy(owner), eq(cadChanges.id, changeId), awaitsDecision()))
  )
}

export async function dropUnsent(owner: CadOwner, changeId: string): Promise<void> {
  await withTenant(owner, () => getDb().delete(cadChanges).where(and(ownedBy(owner), eq(cadChanges.id, changeId), awaitsDecision())))
}

export async function saveOutcome(owner: CadOwner, changeId: string, outcome: CadChangeOutcome): Promise<void> {
  await withTenant(owner, () => getDb().update(cadChanges).set({ outcome }).where(and(ownedBy(owner), eq(cadChanges.id, changeId), eq(cadChanges.status, 'refused'))))
}

export async function closePreview(owner: CadOwner, projectId: string, changeId: string, as: 'dismissedAt' | 'withdrawnAt'): Promise<boolean> {
  const rows = await withTenant(owner, () =>
    getDb()
      .update(cadChanges)
      .set({ [as]: new Date() })
      .where(and(changesOf(owner, projectId), eq(cadChanges.id, changeId), awaitsDecision()))
      .returning({ id: cadChanges.id })
  )
  return rows.length > 0
}

export interface NewCheck {
  projectId: string
  projectKey: string
  cadProjectName: string
  modelRevision: string | null
  report: CadCheckReport
}

export async function saveCheck(owner: CadOwner, check: NewCheck): Promise<CadCheck> {
  const checkedAt = new Date()
  const [row] = await withTenant(owner, () =>
    getDb()
      .insert(cadChecks)
      .values({ ...owner, ...check, checkedAt })
      .onConflictDoUpdate({
        target: [cadChecks.organizationId, cadChecks.userId, cadChecks.projectId, cadChecks.projectKey],
        set: { report: check.report, modelRevision: check.modelRevision, cadProjectName: check.cadProjectName, checkedAt },
      })
      .returning()
  )
  return row
}

export async function findLatestCheck(owner: CadOwner, projectId: string): Promise<CadCheck | null> {
  const [row] = await withTenant(owner, () =>
    getDb()
      .select()
      .from(cadChecks)
      .where(and(eq(cadChecks.organizationId, owner.organizationId), eq(cadChecks.userId, owner.userId), eq(cadChecks.projectId, projectId)))
      .orderBy(desc(cadChecks.checkedAt))
      .limit(1)
  )
  return row ?? null
}
