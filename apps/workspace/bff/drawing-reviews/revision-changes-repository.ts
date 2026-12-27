import 'server-only'
import { and, eq, inArray, isNotNull, isNull, lt, notInArray, or, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { documentAnnotations } from '@/lib/db/schema/document-annotations'
import { MAX_CHANGES_PER_PAGE, revisionChanges, type NewRevisionChange, type RevisionChangeRow } from '@/lib/db/schema/revision-changes'
import { revisionComparisons } from '@/lib/db/schema/revision-comparisons'
import { withTenant } from '@/lib/db/tenant-context'

export type ChangeValues = Omit<NewRevisionChange, 'id' | 'organizationId' | 'comparisonId' | 'createdAt' | 'updatedAt'>

export type ListedChange = RevisionChangeRow & { annotationId: string | null }

/** A link set on the change found at this place holds only while the place still holds that change. */
const sameChange = (column: AnyPgColumn) =>
  sql`CASE WHEN ${revisionChanges.kind} = excluded.kind AND ${revisionChanges.newerBox} = excluded.newer_box THEN ${column} END`

const ofPair = (organizationId: string, comparisonId: string) =>
  and(eq(revisionChanges.organizationId, organizationId), eq(revisionChanges.comparisonId, comparisonId))

const moveLinkedPastTheEnginesPlaces = (tx: DbTransaction, organizationId: string, comparisonId: string, changes: readonly ChangeValues[], at: Date) =>
  tx
    .update(revisionChanges)
    .set({ foundAt: sql`${revisionChanges.foundAt} + ${MAX_CHANGES_PER_PAGE}`, updatedAt: at })
    .where(
      and(
        ofPair(organizationId, comparisonId),
        isNotNull(revisionChanges.fromAnnotationId),
        lt(revisionChanges.foundAt, MAX_CHANGES_PER_PAGE),
        sql`NOT EXISTS (
          SELECT 1 FROM jsonb_to_recordset(${JSON.stringify(changes.map(({ foundAt, kind, newerBox }) => ({ found_at: foundAt, kind, newer_box: newerBox })))}::jsonb)
            AS found(found_at integer, kind text, newer_box jsonb)
          WHERE found.found_at = ${revisionChanges.foundAt} AND found.kind = ${revisionChanges.kind} AND found.newer_box = ${revisionChanges.newerBox})`
      )
    )

/** The changes of one page pair as the engine found them this run: each kept by its place in reading order, none twice, none left from a run before; an Anmerkung's change this run no longer finds at its place moves past the engine's places, never lost. The pair's comparison row is locked first, as the backfill's copy locks it, so a link committed meanwhile is seen. */
export async function saveChanges(
  organizationId: string,
  comparisonId: string,
  changes: readonly ChangeValues[],
  at = new Date()
): Promise<number> {
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      await tx
        .select({ id: revisionComparisons.id })
        .from(revisionComparisons)
        .where(and(eq(revisionComparisons.id, comparisonId), eq(revisionComparisons.organizationId, organizationId)))
        .for('update')
      await moveLinkedPastTheEnginesPlaces(tx, organizationId, comparisonId, changes, at)
      const stale = and(
        ofPair(organizationId, comparisonId),
        lt(revisionChanges.foundAt, MAX_CHANGES_PER_PAGE),
        isNull(revisionChanges.fromAnnotationId),
        notInArray(revisionChanges.foundAt, changes.map((change) => change.foundAt))
      )
      await tx.delete(revisionChanges).where(stale)
      if (changes.length === 0) return 0
      const rows = changes.map((change) => ({ ...change, organizationId, comparisonId, createdAt: at, updatedAt: at }))
      await tx
        .insert(revisionChanges)
        .values(rows)
        .onConflictDoUpdate({
          target: [revisionChanges.comparisonId, revisionChanges.foundAt],
          set: {
            fromAnnotationId: sameChange(revisionChanges.fromAnnotationId),
            newerBox: sql`excluded.newer_box`,
            olderBox: sql`excluded.older_box`,
            kind: sql`excluded.kind`,
            figures: sql`excluded.figures`,
            guard: sql`excluded.guard`,
            area: sql`excluded.area`,
            words: sql`excluded.words`,
            wordsBy: sql`excluded.words_by`,
            move: sql`excluded.move`,
            inkBefore: sql`excluded.ink_before`,
            updatedAt: at,
          },
        })
      return rows.length
    })
  )
}

const SAME_PLACE = 0.0005

async function changeItemIds(organizationId: string, comparisonIds: readonly string[], changes: readonly RevisionChangeRow[]) {
  const keptFrom = new Set(changes.flatMap((change) => change.fromAnnotationId ?? []))
  const { id, kind, foundIn, foundAt, x, y } = documentAnnotations
  const items = await getDb()
    .select({ id, kind, foundIn, foundAt, x, y })
    .from(documentAnnotations)
    .where(
      and(
        eq(documentAnnotations.organizationId, organizationId),
        or(and(eq(kind, 'change'), inArray(foundIn, [...comparisonIds])), inArray(id, [...keptFrom]))
      )
    )
  const ownPins = new Set(items.filter((item) => item.kind !== 'change').map((item) => item.id))
  const written = items.filter((item) => item.kind === 'change' && !keptFrom.has(item.id))
  const atPlace = new Map(written.map((item) => [`${item.foundIn}:${item.foundAt}`, item]))
  return (change: RevisionChangeRow): string | null => {
    if (change.fromAnnotationId) return ownPins.has(change.fromAnnotationId) ? null : change.fromAnnotationId
    const item = atPlace.get(`${change.comparisonId}:${change.foundAt}`)
    const stands = item && Math.abs(item.x - change.newerBox.x) < SAME_PLACE && Math.abs(item.y - change.newerBox.y) < SAME_PLACE
    return stands ? item.id : null
  }
}

/** The changes of the pages read, every one: the engine's below MAX_CHANGES_PER_PAGE and those kept from an Anmerkung past it. */
export async function listChanges(organizationId: string, comparisonIds: readonly string[]): Promise<ListedChange[]> {
  if (comparisonIds.length === 0) return []
  return withTenant({ organizationId }, async () => {
    const changes = await getDb()
      .select()
      .from(revisionChanges)
      .where(and(eq(revisionChanges.organizationId, organizationId), inArray(revisionChanges.comparisonId, [...comparisonIds])))
      .orderBy(revisionChanges.comparisonId, revisionChanges.foundAt)
    if (changes.length === 0) return []
    const itemIdOf = await changeItemIds(organizationId, comparisonIds, changes)
    return changes.map((change) => ({ ...change, annotationId: itemIdOf(change) }))
  })
}
