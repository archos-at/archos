import 'server-only'
import { eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { withTenant } from '@/lib/db/tenant-context'
import { userPreferences } from '@/lib/db/schema/user-preferences'

export async function findUserPreferences(
  workosUserId: string,
  organizationId: string,
): Promise<Record<string, unknown> | null> {
  const db = getDb()
  const [row] = await withTenant({ organizationId, userId: workosUserId }, () =>
    db
      .select({ prefs: userPreferences.prefs })
      .from(userPreferences)
      .where(eq(userPreferences.workosUserId, workosUserId))
      .limit(1),
  )
  return (row?.prefs as Record<string, unknown> | undefined) ?? null
}

/** Lets one change at a time read and write a person's row, so that none puts back what another just replaced. */
export async function changeUserPreferences(
  workosUserId: string,
  organizationId: string,
  patchFor: (current: Record<string, unknown>) => Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const db = getDb()
  const ownRow = eq(userPreferences.workosUserId, workosUserId)
  return withTenant({ organizationId, userId: workosUserId }, () =>
    db.transaction(async (tx) => {
      await tx.insert(userPreferences).values({ workosUserId }).onConflictDoNothing()
      const [row] = await tx.select({ prefs: userPreferences.prefs }).from(userPreferences).where(ownRow).for('update')
      const current = (row?.prefs as Record<string, unknown> | undefined) ?? {}
      const prefs = { ...current, ...patchFor(current) }
      await tx.update(userPreferences).set({ prefs }).where(ownRow)
      return prefs
    }),
  )
}
