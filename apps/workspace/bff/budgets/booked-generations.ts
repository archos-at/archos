import 'server-only'
import { and, eq, gt, inArray } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { llmUsageEvents } from '@/lib/db/schema/budgets'

export const BOOKED_WITHIN_DAYS = 7

export async function bookedGenerations(
  organizationId: string,
  generationIds: readonly string[],
  now: Date = new Date()
): Promise<Set<string>> {
  if (generationIds.length === 0) return new Set()
  const since = new Date(now.getTime() - BOOKED_WITHIN_DAYS * 86_400_000)
  const rows = await getDb()
    .select({ generationId: llmUsageEvents.generationId })
    .from(llmUsageEvents)
    .where(
      and(
        eq(llmUsageEvents.organizationId, organizationId),
        gt(llmUsageEvents.createdAt, since),
        inArray(llmUsageEvents.generationId, [...generationIds])
      )
    )
  return new Set(rows.flatMap(({ generationId }) => (generationId ? [generationId] : [])))
}

export function unbookedEvents<T extends { generationId?: string | null }>(
  events: readonly T[],
  booked: ReadonlySet<string>
): T[] {
  const seen = new Set<string>()
  return events.filter(({ generationId }) => {
    if (!generationId) return true
    if (booked.has(generationId) || seen.has(generationId)) return false
    seen.add(generationId)
    return true
  })
}
