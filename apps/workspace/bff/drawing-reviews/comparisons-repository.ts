import 'server-only'
import { and, desc, eq, inArray, isNotNull, isNull, max, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import {
  revisionComparisons,
  type ComparisonAnswer,
  type ComparisonReason,
  type PickedPoints,
  type RevisionComparisonRow,
} from '@/lib/db/schema/revision-comparisons'
import { MAX_CHANGES_PER_PAGE, revisionChanges } from '@/lib/db/schema/revision-changes'
import { withTenant } from '@/lib/db/tenant-context'

export const MAX_PAGES_SHOWN = 200

export interface ComparisonPair {
  organizationId: string
  documentId: string
  versionId: string | null
  olderDocumentId: string
  olderVersionId: string | null
}

export type ComparisonOutcome = Pick<
  RevisionComparisonRow,
  | 'state'
  | 'alignedBy'
  | 'matrix'
  | 'anchors'
  | 'grid'
  | 'maxDeviationMm'
  | 'detectsFromMm'
  | 'scale'
  | 'titleBlockExcluded'
  | 'notCompared'
  | 'differences'
  | 'leftOut'
  | 'olderPage'
  | 'declared'
> & { reasons: ComparisonReason[]; answers: ComparisonAnswer[] }

const sameOrNull = (column: AnyPgColumn, value: string | null) =>
  value === null ? isNull(column) : eq(column, value)

const pairOnly = (pair: ComparisonPair) =>
  and(
    eq(revisionComparisons.organizationId, pair.organizationId),
    eq(revisionComparisons.documentId, pair.documentId),
    sameOrNull(revisionComparisons.versionId, pair.versionId),
    eq(revisionComparisons.olderDocumentId, pair.olderDocumentId),
    sameOrNull(revisionComparisons.olderVersionId, pair.olderVersionId)
  )

const pairWhere = (pair: ComparisonPair, page: number) => and(pairOnly(pair), eq(revisionComparisons.page, page))

const pairLock = (pair: ComparisonPair, page: number) =>
  sql`SELECT pg_advisory_xact_lock(hashtextextended(${`revision_comparisons:${pair.documentId}:${pair.versionId ?? ''}:${pair.olderDocumentId}:${pair.olderVersionId ?? ''}:${page}`}, 0))`

export async function findComparison(pair: ComparisonPair, page: number): Promise<RevisionComparisonRow | null> {
  const [row] = await withTenant({ organizationId: pair.organizationId }, () =>
    getDb().select().from(revisionComparisons).where(pairWhere(pair, page)).limit(1)
  )
  return row ?? null
}

/** One row per page of a pair, written again when the job runs again; points a person picked stay. */
export async function saveComparison(
  pair: ComparisonPair,
  page: number,
  revisionNumber: number | null,
  outcome: ComparisonOutcome,
  at = new Date()
): Promise<RevisionComparisonRow> {
  const values = { ...outcome, revisionNumber, comparedAt: at, updatedAt: at }
  return withTenant({ organizationId: pair.organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx.execute(pairLock(pair, page))
      const [existing] = await tx.select({ id: revisionComparisons.id }).from(revisionComparisons).where(pairWhere(pair, page)).limit(1)
      if (existing) {
        const [row] = await tx.update(revisionComparisons).set(values).where(eq(revisionComparisons.id, existing.id)).returning()
        return row
      }
      const [row] = await tx
        .insert(revisionComparisons)
        .values({ ...values, ...pair, page, createdAt: at })
        .returning()
      return row
    })
  )
}

/** Two points on each revision a person picked after the comparison could not align a page: the job runs again. */
export async function pickComparisonPoints(input: {
  organizationId: string
  comparisonId: string
  points: PickedPoints
  pointsBy: string
  at?: Date
}): Promise<RevisionComparisonRow | null> {
  const at = input.at ?? new Date()
  const [row] = await withTenant({ organizationId: input.organizationId }, () =>
    getDb()
      .update(revisionComparisons)
      .set({ points: input.points, pointsBy: input.pointsBy, state: 'pending', updatedAt: at })
      .where(
        and(
          eq(revisionComparisons.organizationId, input.organizationId),
          eq(revisionComparisons.id, input.comparisonId),
          eq(revisionComparisons.state, 'failed')
        )
      )
      .returning()
  )
  return row ?? null
}

export async function releasePickedPages(pair: ComparisonPair, pages: readonly number[], at = new Date()): Promise<number> {
  if (pages.length === 0) return 0
  const rows = await withTenant({ organizationId: pair.organizationId }, () =>
    getDb()
      .update(revisionComparisons)
      .set({ state: 'failed', updatedAt: at })
      .where(and(pairOnly(pair), inArray(revisionComparisons.page, [...pages]), eq(revisionComparisons.state, 'pending')))
      .returning({ id: revisionComparisons.id })
  )
  return rows.length
}

const INTERRUPTED: ComparisonReason = { reason: 'interrupted', side: null, count: null }

export async function keepInterrupted(pair: ComparisonPair, revisionNumber: number | null, at = new Date()): Promise<void> {
  const kept = await listPairComparisons(pair)
  if (kept.some((row) => row.state === 'failed' && row.reasons.some(({ reason }) => reason === INTERRUPTED.reason))) return
  const page = Math.max(0, ...kept.map((row) => row.page)) + 1
  await withTenant({ organizationId: pair.organizationId }, () =>
    getDb().insert(revisionComparisons).values({ ...pair, page, revisionNumber, state: 'failed', reasons: [INTERRUPTED], comparedAt: at, createdAt: at, updatedAt: at })
  )
}

export async function dropInterrupted(pair: ComparisonPair): Promise<void> {
  await withTenant({ organizationId: pair.organizationId }, () =>
    getDb()
      .delete(revisionComparisons)
      .where(and(pairOnly(pair), eq(revisionComparisons.state, 'failed'), sql`${revisionComparisons.reasons} @> ${JSON.stringify([{ reason: INTERRUPTED.reason }])}::jsonb`))
  )
}

export async function listPairComparisons(pair: ComparisonPair): Promise<RevisionComparisonRow[]> {
  return withTenant({ organizationId: pair.organizationId }, () =>
    getDb()
      .select()
      .from(revisionComparisons)
      .where(pairOnly(pair))
      .orderBy(revisionComparisons.page)
  )
}

export async function listShownPages(pair: ComparisonPair): Promise<{ pages: RevisionComparisonRow[]; cut: boolean }> {
  const rows = await withTenant({ organizationId: pair.organizationId }, () =>
    getDb()
      .select()
      .from(revisionComparisons)
      .where(pairOnly(pair))
      .orderBy(sql`${revisionComparisons.state} = 'aligned'`, revisionComparisons.page)
      .limit(MAX_PAGES_SHOWN + 1)
  )
  return { pages: rows.slice(0, MAX_PAGES_SHOWN).sort((a, b) => a.page - b.page), cut: rows.length > MAX_PAGES_SHOWN }
}

export async function findCurrentPair(organizationId: string, documentId: string, publishedVersionId: string | null): Promise<ComparisonPair | null> {
  const { versionId, olderDocumentId, olderVersionId } = revisionComparisons
  const [newest] = await withTenant({ organizationId }, () =>
    getDb()
      .select({ versionId, olderDocumentId, olderVersionId })
      .from(revisionComparisons)
      .where(
        and(
          eq(revisionComparisons.organizationId, organizationId),
          eq(revisionComparisons.documentId, documentId),
          publishedVersionId === null ? undefined : eq(versionId, publishedVersionId)
        )
      )
      .orderBy(desc(revisionComparisons.createdAt), revisionComparisons.page)
      .limit(1)
  )
  return newest ? { organizationId, documentId, ...newest } : null
}

export async function countDifferencesByVersion(organizationId: string, documentId: string): Promise<Array<{ versionId: string; changes: number }>> {
  const { versionId, olderDocumentId, olderVersionId, createdAt, state, differences } = revisionComparisons
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .selectDistinctOn([versionId], {
        versionId,
        changes: sql<number>`coalesce(sum(${differences}) FILTER (WHERE ${state} = 'aligned'), 0)::int`,
      })
      .from(revisionComparisons)
      .where(and(eq(revisionComparisons.organizationId, organizationId), eq(revisionComparisons.documentId, documentId), isNotNull(versionId)))
      .groupBy(versionId, olderDocumentId, olderVersionId)
      .orderBy(versionId, desc(max(createdAt)))
  )
  return rows.flatMap((row) => (row.versionId ? [{ versionId: row.versionId, changes: row.changes }] : []))
}

/** Which differences of a comparison already are items, or are held by an Anmerkung's change, so running it again writes none twice. */
export async function writtenFindings(organizationId: string, comparisonId: string): Promise<Set<number>> {
  return withTenant({ organizationId }, async () => {
    const db = getDb()
    const items = await db
      .select({ foundAt: documentAnnotations.foundAt })
      .from(documentAnnotations)
      .where(
        and(
          eq(documentAnnotations.organizationId, organizationId),
          eq(documentAnnotations.foundIn, comparisonId),
          isNotNull(documentAnnotations.foundAt)
        )
      )
    const held = await db
      .select({ foundAt: revisionChanges.foundAt })
      .from(revisionChanges)
      .where(
        and(
          eq(revisionChanges.organizationId, organizationId),
          eq(revisionChanges.comparisonId, comparisonId),
          isNotNull(revisionChanges.fromAnnotationId)
        )
      )
    const placeOf = (foundAt: number) => (foundAt >= MAX_CHANGES_PER_PAGE ? foundAt - MAX_CHANGES_PER_PAGE : foundAt)
    return new Set([...items.flatMap((row) => (row.foundAt === null ? [] : [row.foundAt])), ...held.map((row) => placeOf(row.foundAt))])
  })
}
