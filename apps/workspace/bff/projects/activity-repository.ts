import 'server-only'
import { and, eq, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { calendarDayOf, fromDayOn } from '@/lib/db/predicates'
import type { DayInZone } from '@/lib/day-bound'
import { conversations } from '@/lib/db/schema/conversations'
import { messages } from '@/lib/db/schema/messages'

export interface DailyQuestions {
  day: string
  questions: number
}

export async function countQuestionsPerDay(
  organizationId: string,
  projectId: string,
  since: DayInZone
): Promise<DailyQuestions[]> {
  const db = getDb()
  const rows = await db
    .select({
      day: calendarDayOf(messages.createdAt, since.timeZone),
      questions: sql<string>`count(*)`,
    })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(
      and(
        eq(conversations.organizationId, organizationId),
        eq(conversations.projectId, projectId),
        eq(messages.role, 'user'),
        fromDayOn(messages.createdAt, since)
      )
    )
    .groupBy(sql`1`)

  return rows.map((row) => ({ day: row.day, questions: Number(row.questions) }))
}

export async function countAskingPeople(
  organizationId: string,
  projectId: string,
  since: DayInZone
): Promise<number> {
  const db = getDb()
  const [row] = await db
    .select({ people: sql<string>`count(distinct ${messages.authorUserId})` })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(
      and(
        eq(conversations.organizationId, organizationId),
        eq(conversations.projectId, projectId),
        eq(messages.role, 'user'),
        fromDayOn(messages.createdAt, since)
      )
    )
  return Number(row?.people ?? 0)
}
