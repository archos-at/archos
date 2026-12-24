import 'server-only'
import { and, eq, lt, ne } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { cadShowings, type CadShowing } from '@/lib/db/schema/cad'
import { withTenant } from '@/lib/db/tenant-context'
import type { CadOwner } from './live'
import type { CadPlan } from './picture'
import type { CadShowInput } from './show-wire'

const KEPT_MS = 30 * 24 * 60 * 60_000

const showingsOf = (owner: CadOwner) => and(eq(cadShowings.organizationId, owner.organizationId), eq(cadShowings.userId, owner.userId))

export interface NewShowing {
  answerId: string
  projectId: string
  instanceId: string
  input: CadShowInput
  elements: number
  plan: CadPlan | null
  showing: boolean
  paintedNothing: boolean
}

/** The program draws one highlight at a time: whatever was asked for last ends the one before. */
export async function replaceShowing(owner: CadOwner, next: NewShowing | null, now: Date): Promise<void> {
  await withTenant(owner, () =>
    getDb().transaction(async (tx) => {
      await tx.update(cadShowings).set({ showing: false }).where(and(showingsOf(owner), eq(cadShowings.showing, true)))
      if (!next) return
      await tx.delete(cadShowings).where(and(showingsOf(owner), lt(cadShowings.shownAt, new Date(now.getTime() - KEPT_MS))))
      const kept = { ...next, shownAt: now }
      await tx
        .insert(cadShowings)
        .values({ ...owner, ...kept })
        .onConflictDoUpdate({ target: [cadShowings.organizationId, cadShowings.userId, cadShowings.answerId], set: kept })
    })
  )
}

/** Keeps what an answer read for it to show later; whatever the answer already holds, shown or read, stays. */
export async function keepUnlessHeld(owner: CadOwner, next: NewShowing, now: Date): Promise<void> {
  await withTenant(owner, () =>
    getDb()
      .insert(cadShowings)
      .values({ ...owner, ...next, shownAt: now })
      .onConflictDoNothing({ target: [cadShowings.organizationId, cadShowings.userId, cadShowings.answerId] })
  )
}

/** True where another answer's highlight stood. */
export async function endOtherShowing(owner: CadOwner, answerId?: string | null): Promise<boolean> {
  const others = and(showingsOf(owner), eq(cadShowings.showing, true), answerId ? ne(cadShowings.answerId, answerId) : undefined)
  const ended = await withTenant(owner, () => getDb().update(cadShowings).set({ showing: false }).where(others).returning({ answerId: cadShowings.answerId }))
  return ended.length > 0
}

export async function findShowing(owner: CadOwner, projectId: string, answerId: string): Promise<CadShowing | null> {
  const [row] = await withTenant(owner, () =>
    getDb()
      .select()
      .from(cadShowings)
      .where(and(showingsOf(owner), eq(cadShowings.projectId, projectId), eq(cadShowings.answerId, answerId)))
      .limit(1)
  )
  return row ?? null
}
