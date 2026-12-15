import 'server-only'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { documentVersionReviews, documentVersions, type DocumentVersionReview } from '@/lib/db/schema/document-versions'

/** The newest review round of each version: what `versionStanding` reads. */
export async function latestRoundsFor(
  versionIds: readonly string[],
  organizationId: string,
): Promise<Map<string, DocumentVersionReview>> {
  if (versionIds.length === 0) return new Map()
  const db = getDb()
  const rows = await db
    .selectDistinctOn([documentVersionReviews.versionId])
    .from(documentVersionReviews)
    .where(
      and(
        eq(documentVersionReviews.organizationId, organizationId),
        inArray(documentVersionReviews.versionId, [...versionIds]),
      ),
    )
    .orderBy(
      documentVersionReviews.versionId,
      sql`(${documentVersionReviews.outcome} = 'requested') DESC`,
      desc(sql`coalesce(${documentVersionReviews.decidedAt}, ${documentVersionReviews.requestedAt})`),
      desc(documentVersionReviews.createdAt),
    )
  return new Map(rows.map((row) => [row.versionId, row]))
}

export async function latestRoundOf(versionId: string, organizationId: string): Promise<DocumentVersionReview | null> {
  return (await latestRoundsFor([versionId], organizationId)).get(versionId) ?? null
}

/** The last refusal of a document's versions, newest first: who to send the next round to. */
export async function lastRefusalOf(
  documentId: string,
  organizationId: string,
): Promise<DocumentVersionReview | null> {
  const db = getDb()
  const [row] = await db
    .select()
    .from(documentVersionReviews)
    .where(
      and(
        eq(documentVersionReviews.organizationId, organizationId),
        eq(documentVersionReviews.documentId, documentId),
        inArray(documentVersionReviews.outcome, ['changes_requested', 'rejected']),
      ),
    )
    .orderBy(desc(documentVersionReviews.decidedAt))
    .limit(1)
  return row ?? null
}

/** A SQL condition: the version row in scope has an open round (`open`) or none (`none`). */
export function roundCondition(round: 'open' | 'none' | 'any') {
  if (round === 'any') return undefined
  const open = sql`exists (
    select 1 from ${documentVersionReviews} r
    where r.version_id = ${documentVersions.id} and r.outcome = 'requested'
  )`
  return round === 'open' ? open : sql`not ${open}`
}
