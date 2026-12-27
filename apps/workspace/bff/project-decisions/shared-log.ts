import 'server-only'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { getDb } from '@/lib/db'
import { projectDecisionMeanings, projectDecisions } from '@/lib/db/schema/project-decisions'
import { withTenant } from '@/lib/db/tenant-context'
import { cosineSimilaritySql, embedNotes, MAX_EMBED_BATCH, type EmbeddedNote } from '@/lib/knowledge/embeddings'
import { isOrgFeatureEnabled } from '@/lib/workos/feature-flags'
import { ofStanding } from './reach'
import type { DecisionStanding } from './vocabulary'

/** A decision as everybody in its project reads it. Internal ones are never among them. */
export interface SharedDecision {
  id: string
  projectId: string
  number: number
  standing: DecisionStanding
  statement: string
  folder: string | null
  appliesTo: string | null
  reason: string | null
  day: string
}

export interface FoundSharedDecision extends SharedDecision {
  relevance: number | null
}

const day = sql<string>`coalesce(${projectDecisions.decidedOn}, ${projectDecisions.writtenAt}::date)`
const meant = sql<string>`concat_ws(' ', nullif(${projectDecisions.question}, ${projectDecisions.statement}), ${projectDecisions.statement})`

interface SharedLogQuery {
  readonly standing: DecisionStanding
  readonly limit: number
  readonly near?: EmbeddedNote | null
}

/** The callers have checked that the reader opens these projects. */
export async function sharedDecisions(
  organizationId: string,
  projectIds: readonly string[],
  { standing, limit, near }: SharedLogQuery
): Promise<FoundSharedDecision[]> {
  if (projectIds.length === 0 || !(await isOrgFeatureEnabled(FEATURE_FLAGS.decisionLog, organizationId))) return []
  const relevance = near ? cosineSimilaritySql(projectDecisionMeanings.embedding, near.vector) : sql<number | null>`null::double precision`
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({
        id: projectDecisions.id,
        projectId: projectDecisions.projectId,
        number: projectDecisions.number,
        statement: projectDecisions.statement,
        folder: projectDecisions.folder,
        appliesTo: projectDecisions.appliesTo,
        reason: projectDecisions.reason,
        day: sql<string>`${day}::text`,
        relevance,
        meant,
      })
      .from(projectDecisions)
      .leftJoin(
        projectDecisionMeanings,
        and(
          eq(projectDecisionMeanings.decisionId, projectDecisions.id),
          eq(projectDecisionMeanings.meant, sql`md5(${meant})`),
          near ? eq(projectDecisionMeanings.embeddingModel, near.fingerprint) : undefined
        )
      )
      .where(
        and(
          eq(projectDecisions.organizationId, organizationId),
          inArray(projectDecisions.projectId, [...projectIds]),
          eq(projectDecisions.internal, false),
          ofStanding(standing)
        )
      )
      .orderBy(...(near ? [sql`${relevance} DESC NULLS LAST`] : []), sql`${day} DESC`, desc(projectDecisions.number))
      .limit(limit)
  )
  if (near) void keepMeanings(organizationId, rows.filter((row) => row.relevance === null))
  return rows.map(({ meant: _meant, relevance: found, ...row }) => ({ ...row, standing, relevance: found === null ? null : Number(found) }))
}

/** Best effort: a decision without one is still found by its words, and the next search makes it up. */
async function keepMeanings(organizationId: string, decisions: readonly { id: string; meant: string }[]): Promise<void> {
  const batch = decisions.slice(0, MAX_EMBED_BATCH)
  if (batch.length === 0) return
  try {
    const embedded = await embedNotes(organizationId, batch.map((one) => one.meant))
    if (!embedded) return
    await withTenant({ organizationId }, () =>
      getDb()
        .insert(projectDecisionMeanings)
        .values(
          batch.map(({ id, meant: wording }, index) => ({
            decisionId: id,
            organizationId,
            meant: sql`md5(${wording})`,
            embedding: embedded[index].vector,
            embeddingModel: embedded[index].fingerprint,
          }))
        )
        .onConflictDoUpdate({
          target: projectDecisionMeanings.decisionId,
          set: { meant: sql`excluded.meant`, embedding: sql`excluded.embedding`, embeddingModel: sql`excluded.embedding_model` },
        })
    )
  } catch (error) {
    console.warn('[decisions] Could not keep what a decision means:', error)
  }
}

export async function keepMeaningOf(organizationId: string, decisionId: string): Promise<void> {
  try {
    const rows = await withTenant({ organizationId }, () =>
      getDb()
        .select({ id: projectDecisions.id, meant })
        .from(projectDecisions)
        .where(and(eq(projectDecisions.organizationId, organizationId), eq(projectDecisions.id, decisionId), eq(projectDecisions.internal, false)))
    )
    await keepMeanings(organizationId, rows)
  } catch (error) {
    console.warn('[decisions] Could not read a decision to keep what it means:', error)
  }
}
