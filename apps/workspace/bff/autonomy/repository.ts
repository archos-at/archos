import 'server-only'
import { eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { userPreferences } from '@/lib/db/schema/user-preferences'
import { withTenant } from '@/lib/db/tenant-context'
import type { WorkMode } from './wire'

export interface ModeOwner {
  organizationId: string
  userId: string
}

export async function findWorkMode({ organizationId, userId }: ModeOwner): Promise<WorkMode> {
  const [row] = await withTenant({ organizationId, userId }, () =>
    getDb().select({ mode: userPreferences.workMode }).from(userPreferences).where(eq(userPreferences.workosUserId, userId)).limit(1)
  )
  return row?.mode ?? 'ask'
}

export async function saveWorkMode({ organizationId, userId }: ModeOwner, workMode: WorkMode): Promise<void> {
  await withTenant({ organizationId, userId }, () =>
    getDb().insert(userPreferences).values({ workosUserId: userId, workMode }).onConflictDoUpdate({ target: userPreferences.workosUserId, set: { workMode } })
  )
}
