import 'server-only'
import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { knowledgeSourceComparisons } from '@/lib/db/schema/knowledge-platform'
import type { ComparedSource } from '@/lib/db/schema/knowledge-records'
import type { Tx } from '../store/repository'

/** `captureId` null is the record's own text. */
export type Comparison = ComparedSource & { revisionId: string; captureId: string | null }

export async function insertComparisons(tx: Tx, requestId: string, by: string, comparisons: readonly Comparison[]): Promise<void> {
  if (comparisons.length === 0) return
  await tx
    .insert(knowledgeSourceComparisons)
    .values(comparisons.map((one) => ({ ...one, id: randomUUID(), changeRequestId: requestId, comparedAt: new Date(one.comparedAt), createdBy: by })))
    .onConflictDoNothing()
}

export async function comparisonsOf(tx: Tx, requestId: string): Promise<Map<string, ComparedSource[]>> {
  const rows = await tx
    .select()
    .from(knowledgeSourceComparisons)
    .where(eq(knowledgeSourceComparisons.changeRequestId, requestId))
    .orderBy(knowledgeSourceComparisons.createdAt, knowledgeSourceComparisons.id)
  const byRevision = new Map<string, ComparedSource[]>()
  for (const row of rows) {
    const compared = { sourceId: row.sourceId, url: row.url, sha256: row.sha256, comparedAt: row.comparedAt.toISOString() }
    byRevision.set(row.revisionId, [...(byRevision.get(row.revisionId) ?? []), compared])
  }
  return byRevision
}
