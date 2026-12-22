import 'server-only'
import { and, desc, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { cadChanges, cadChecks, type CadChange, type CadCheck } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import type { CadOwner } from './live'
import type { CadChangeInput, CadChangeRow, CadCheckReport } from './wire'

const RECENT_CHANGES = 20

const changesOf = (owner: CadOwner, projectId: string) =>
  and(eq(cadChanges.organizationId, owner.organizationId), eq(cadChanges.userId, owner.userId), eq(cadChanges.projectId, projectId))

export interface NewChange {
  projectId: string
  projectKey: string
  cadProjectName: string
  input: CadChangeInput
  basis: string
  changes: CadChangeRow[]
}

export async function insertChange(owner: CadOwner, change: NewChange): Promise<CadChange> {
  const [row] = await withTenant(owner, () =>
    getDb()
      .insert(cadChanges)
      .values({ ...owner, ...change, title: change.input.title })
      .returning()
  )
  return row
}

export async function findChange(owner: CadOwner, projectId: string, changeId: string): Promise<CadChange | null> {
  const [row] = await withTenant(owner, () =>
    getDb().select().from(cadChanges).where(and(changesOf(owner, projectId), eq(cadChanges.id, changeId))).limit(1)
  )
  return row ?? null
}

export async function listRecentChanges(owner: CadOwner, projectId: string): Promise<CadChange[]> {
  return withTenant(owner, () =>
    getDb().select().from(cadChanges).where(changesOf(owner, projectId)).orderBy(desc(cadChanges.createdAt), desc(cadChanges.id)).limit(RECENT_CHANGES)
  )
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
