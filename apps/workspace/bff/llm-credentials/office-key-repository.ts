import 'server-only'
import { and, eq, gte, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { llmUsageEvents } from '@/lib/db/schema/budgets'
import { officeModelKeys, type NewOfficeModelKey, type OfficeModelKey } from '@/lib/db/schema/office-model-keys'

export async function getOfficeKey(organizationId: string): Promise<OfficeModelKey | null> {
  const [row] = await getDb()
    .select()
    .from(officeModelKeys)
    .where(eq(officeModelKeys.organizationId, organizationId))
    .limit(1)
  return row ?? null
}

export async function insertOfficeKeyIfNone(values: NewOfficeModelKey): Promise<boolean> {
  const inserted = await getDb()
    .insert(officeModelKeys)
    .values(values)
    .onConflictDoNothing({ target: officeModelKeys.organizationId })
    .returning({ id: officeModelKeys.id })
  return inserted.length > 0
}

export type HeldOfficeKey = Pick<OfficeModelKey, 'organizationId' | 'openrouterHash' | 'createdAt'>

export async function listOfficeKeys(): Promise<HeldOfficeKey[]> {
  return getDb()
    .select({
      organizationId: officeModelKeys.organizationId,
      openrouterHash: officeModelKeys.openrouterHash,
      createdAt: officeModelKeys.createdAt,
    })
    .from(officeModelKeys)
}

export async function bookedOnOurKeysUsd(organizationId: string, since: Date): Promise<number> {
  const [row] = await getDb()
    .select({ costUsd: sql<string>`coalesce(sum(${llmUsageEvents.costUsd}), 0)` })
    .from(llmUsageEvents)
    .where(
      and(
        eq(llmUsageEvents.organizationId, organizationId),
        gte(llmUsageEvents.createdAt, since),
        sql`${llmUsageEvents.isByok} is not true`,
      ),
    )
  return Number(row?.costUsd ?? 0)
}
