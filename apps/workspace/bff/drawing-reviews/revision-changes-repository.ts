import 'server-only'
import { and, eq, gte, inArray, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { revisionChanges, type NewRevisionChange, type RevisionChangeRow } from '@/lib/db/schema/revision-changes'
import { withTenant } from '@/lib/db/tenant-context'

export const MAX_CHANGES_READ = 2_000

export type ChangeValues = Omit<NewRevisionChange, 'id' | 'organizationId' | 'comparisonId' | 'createdAt' | 'updatedAt'>

/** The changes of one page pair as the engine found them this run: each kept by its place in reading order, none twice. */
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
        gte(revisionChanges.foundAt, changes.length),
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

export async function listChanges(organizationId: string, comparisonIds: readonly string[]): Promise<RevisionChangeRow[]> {
  if (comparisonIds.length === 0) return []
  return withTenant({ organizationId }, () =>
    getDb()
      .select()
      .from(revisionChanges)
      .where(and(eq(revisionChanges.organizationId, organizationId), inArray(revisionChanges.comparisonId, [...comparisonIds])))
      .orderBy(revisionChanges.comparisonId, revisionChanges.foundAt)
      .limit(MAX_CHANGES_READ)
  )
}
