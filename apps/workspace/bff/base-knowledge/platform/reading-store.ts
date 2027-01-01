import 'server-only'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { knowledgeSourceReadings } from '@/lib/db/schema/knowledge-platform'
import type { ReaderDoubt } from '@/lib/db/schema/knowledge-records'
import type { Tx } from '../store/repository'

export type Reading = Pick<typeof knowledgeSourceReadings.$inferSelect, 'revisionId' | 'contentSha256' | 'verdict' | 'doubts' | 'model' | 'traceId'>

export async function insertReadings(tx: Tx, requestId: string, by: string, readings: readonly Reading[]): Promise<void> {
  if (readings.length === 0) return
  await tx
    .insert(knowledgeSourceReadings)
    .values(readings.map((reading) => ({ ...reading, changeRequestId: requestId, createdBy: by })))
    .onConflictDoNothing()
}

export async function readingsOf(tx: Tx, requestId: string): Promise<Map<string, (Reading & { readAt: Date })[]>> {
  const rows = await tx
    .select()
    .from(knowledgeSourceReadings)
    .where(eq(knowledgeSourceReadings.changeRequestId, requestId))
    .orderBy(desc(knowledgeSourceReadings.readAt), knowledgeSourceReadings.contentSha256)
  return Map.groupBy(rows, (row) => row.revisionId)
}

/** One doubt outweighs every other reading of a revision. */
export const doubtsIn = (readings: readonly Reading[] | undefined): ReaderDoubt[] => (readings ?? []).flatMap((reading) => reading.doubts)

/** Doubts about the very same entry and passages in any request: proposing it again asks for no second opinion. */
export async function doubtsAboutTheSame(tx: Tx, contents: readonly string[]): Promise<Map<string, { doubts: ReaderDoubt[]; model: string; traceId: string | null }>> {
  if (contents.length === 0) return new Map()
  const rows = await tx
    .select()
    .from(knowledgeSourceReadings)
    .where(and(eq(knowledgeSourceReadings.verdict, 'doubt'), inArray(knowledgeSourceReadings.contentSha256, [...contents])))
  return new Map(rows.map((row) => [row.contentSha256, row]))
}
