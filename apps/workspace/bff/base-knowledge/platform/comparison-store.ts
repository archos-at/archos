import 'server-only'
import { randomUUID } from 'node:crypto'
import { eq, sql } from 'drizzle-orm'
import { sqlTextArray } from '@/lib/db/sql-list'
import { knowledgeSourceComparisons } from '@/lib/db/schema/knowledge-platform'
import type { CitedPassage, ComparedSource } from '@/lib/db/schema/knowledge-records'
import type { Tx } from '../store/repository'

/** `captureId` null is the record's own text. */
export type Comparison = ComparedSource & { revisionId: string; captureId: string | null; sourceRevisionId: string | null; passages: CitedPassage[] }

export async function insertComparisons(tx: Tx, requestId: string, by: string, comparisons: readonly Comparison[]): Promise<void> {
  if (comparisons.length === 0) return
  await tx
    .insert(knowledgeSourceComparisons)
    .values(comparisons.map((one) => ({ ...one, id: randomUUID(), changeRequestId: requestId, comparedAt: new Date(one.comparedAt), createdBy: by })))
    .onConflictDoNothing()
}

const orderedRows = (tx: Tx, requestId: string) =>
  tx
    .select()
    .from(knowledgeSourceComparisons)
    .where(eq(knowledgeSourceComparisons.changeRequestId, requestId))
    .orderBy(knowledgeSourceComparisons.createdAt, knowledgeSourceComparisons.id)

export async function comparisonsOf(tx: Tx, requestId: string): Promise<Map<string, ComparedSource[]>> {
  const byRevision = new Map<string, ComparedSource[]>()
  for (const row of await orderedRows(tx, requestId)) {
    const compared = { sourceId: row.sourceId, url: row.url, sha256: row.sha256, comparedAt: row.comparedAt.toISOString() }
    byRevision.set(row.revisionId, [...(byRevision.get(row.revisionId) ?? []), compared])
  }
  return byRevision
}

export type PagePassage = CitedPassage & { url: string }

export async function comparedPassagesOf(tx: Tx, requestId: string): Promise<Map<string, PagePassage[]>> {
  const byRevision = new Map<string, PagePassage[]>()
  for (const { revisionId, url, passages } of await orderedRows(tx, requestId)) {
    byRevision.set(revisionId, [...(byRevision.get(revisionId) ?? []), ...passages.map((passage) => ({ ...passage, url }))])
  }
  return byRevision
}

export async function revisionsUncompared(tx: Tx, revisionIds: readonly string[]): Promise<Set<string>> {
  const rows = await tx.execute<{ id: string }>(sql`SELECT id FROM unnest(${sqlTextArray([...revisionIds])}) AS id WHERE knowledge_revision_uncompared(id::uuid)`)
  return new Set(rows.map((row) => row.id))
}

export async function sourcesStanding<T extends { key: string; revisionId: string }>(tx: Tx, sources: readonly T[]): Promise<T[]> {
  if (sources.length === 0) return []
  const rows = await tx.execute<{ id: string }>(sql`
    SELECT r.head_revision_id::text AS id FROM knowledge_records r
    WHERE r.head_revision_id::text = ANY(${sqlTextArray(sources.map((source) => source.revisionId))})
      AND knowledge_comparing_source_stands(substr(r.id, length('source:') + 1), r.head_revision_id)`)
  const standing = new Set(rows.map((row) => row.id))
  return sources.filter((source) => standing.has(source.revisionId))
}
