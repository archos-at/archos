import 'server-only'
import { and, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { getDb } from '@/lib/db'
import {
  MAX_CHANGES_PER_PAGE,
  revisionChanges,
  type NewRevisionChange,
  type RevisionChangeRow,
} from '@/lib/db/schema/revision-changes'
import { withTenant } from '@/lib/db/tenant-context'

export type ChangeValues = Omit<NewRevisionChange, 'id' | 'organizationId' | 'comparisonId' | 'createdAt' | 'updatedAt'>

/** A link set on the change found at this place holds only while the place still holds that change. */
const sameChange = (column: AnyPgColumn) =>
  sql`CASE WHEN ${revisionChanges.kind} = excluded.kind AND ${revisionChanges.newerBox} = excluded.newer_box THEN ${column} END`

/** The changes of one page pair as the engine found them this run: each kept by its place in reading order, none twice, none left from a run before. */
export async function saveChanges(
  organizationId: string,
  comparisonId: string,
  changes: readonly ChangeValues[],
  at = new Date()
): Promise<number> {
  return withTenant({ organizationId }, () =>
    getDb().transaction(async (tx) => {
      const stale = and(
        eq(revisionChanges.organizationId, organizationId),
        eq(revisionChanges.comparisonId, comparisonId),
        notInArray(revisionChanges.foundAt, changes.map((change) => change.foundAt)),
        isNull(revisionChanges.fromAnnotationId)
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
            annotationId: sameChange(revisionChanges.annotationId),
            declaredRow: sameChange(revisionChanges.declaredRow),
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

/** The changes of the pages read, every one: a page holds at most MAX_CHANGES_PER_PAGE, so the bound never cuts one. */
export async function listChanges(organizationId: string, comparisonIds: readonly string[]): Promise<RevisionChangeRow[]> {
  if (comparisonIds.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(revisionChanges)
      .where(and(eq(revisionChanges.organizationId, organizationId), inArray(revisionChanges.comparisonId, [...comparisonIds])))
      .orderBy(revisionChanges.comparisonId, revisionChanges.foundAt)
      .limit(comparisonIds.length * MAX_CHANGES_PER_PAGE)
  )
}
