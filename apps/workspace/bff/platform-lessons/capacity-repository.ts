import 'server-only'
import { desc, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { platformLessonEvents, platformLessons, type PlatformLesson } from '@/lib/db/schema/platform-lessons'
import { selectCapacityEvictions } from './capacity'
import { retireLessonsIn, type Tx, type updateLessonWithEvent } from './repository'

async function evictOverCapacityIn(
  tx: Tx,
  maxActive: number,
  actor: string,
  protectedId?: string
): Promise<string[]> {
  const active = await tx
    .select({ id: platformLessons.id })
    .from(platformLessons)
    .where(eq(platformLessons.status, 'active'))
    .orderBy(desc(platformLessons.lastReportedAt), desc(platformLessons.reportCount))
  const excess = selectCapacityEvictions(active, maxActive, protectedId)
  if (excess.length === 0) return []
  await retireLessonsIn(tx, excess, 'evicted_capacity', actor)
  return excess
}

export async function evictActiveOverCapacity(maxActive: number, actor: string): Promise<string[]> {
  return getDb().transaction((tx) => evictOverCapacityIn(tx, maxActive, actor))
}

export async function activateLessonWithCapacity(
  lessonId: string,
  patch: Parameters<typeof updateLessonWithEvent>[1],
  event: Parameters<typeof updateLessonWithEvent>[2],
  maxActive: number
): Promise<{ row: PlatformLesson; evictedIds: string[] } | null> {
  return getDb().transaction(async (tx) => {
    const [updated] = await tx
      .update(platformLessons)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(platformLessons.id, lessonId))
      .returning()
    if (!updated) return null
    await tx.insert(platformLessonEvents).values({ ...event, lessonId })
    const evictedIds = await evictOverCapacityIn(tx, maxActive, event.actor, lessonId)
    return { row: updated, evictedIds }
  })
}
