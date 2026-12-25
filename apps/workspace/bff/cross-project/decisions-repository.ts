import 'server-only'
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { contentTokens, jaccardSimilarity, normalizeContentGerman } from '@/lib/knowledge/consolidation'
import { cosineSimilaritySql, embedNote } from '@/lib/knowledge/embeddings'
import { fuseHybridRelevance } from '@/lib/knowledge/recall-scoring'
import { projectMemory, type ProjectMemoryKind, type ProjectMemoryVerification } from '@/lib/db/schema/project-memory'
import { SCREENED_ONLY } from '@/lib/documents/visibility'
import { withServedEvidence } from '@/lib/projects/memory-evidence'
import { sharedDecisions } from '@/lib/project-decisions/shared-log'
import { memoryVisibleTo } from '@/lib/projects/memory-service'
import { isConfirmedMemory } from './decision-origin'

export const DECISION_KINDS: readonly ProjectMemoryKind[] = ['decision', 'constraint']

export const CROSS_PROJECT_MAX_DECISIONS = 6

export interface DecisionScope {
  projectId: string
  readableFolderIds: readonly string[]
}

export interface FoundDecision {
  projectId: string
  kind: ProjectMemoryKind
  /** Set for one from the project's decision log, null for a note the project's memory holds. */
  decisionId: string | null
  content: string
  reason: string | null
  confirmed: boolean
  verification: ProjectMemoryVerification
  evidence: { fileName: string; page: string | null }[]
  updatedAt: Date
  restrictedFolderIds: string[] | null
}

const DECISION_CANDIDATES = 300

interface Candidate {
  readonly near: number | null
  readonly found: FoundDecision
}

/** What the projects decided: their decision logs, and the decisions and constraints their memory still holds. */
export async function searchProjectDecisions(
  organizationId: string,
  scopes: readonly DecisionScope[],
  question: string,
  limit: number = CROSS_PROJECT_MAX_DECISIONS
): Promise<FoundDecision[]> {
  if (scopes.length === 0 || !question.trim()) return []
  const embedded = await embedNote(question, { timeoutMs: 1500 })
  const relevance = embedded
    ? cosineSimilaritySql(projectMemory.embedding, embedded.vector)
    : sql<number | null>`null::double precision`
  const visible = or(
    ...scopes.map((scope) => and(eq(projectMemory.projectId, scope.projectId), memoryVisibleTo(scope.readableFolderIds)))
  )
  const notesFound = getDb()
    .select({
      projectId: projectMemory.projectId,
      kind: projectMemory.kind,
      content: projectMemory.content,
      verification: projectMemory.verification,
      provenanceType: projectMemory.provenanceType,
      pinned: projectMemory.pinned,
      evidence: projectMemory.evidence,
      updatedAt: projectMemory.updatedAt,
      restrictedFolderIds: projectMemory.restrictedFolderIds,
      relevance,
      embeddingModel: projectMemory.embeddingModel,
    })
    .from(projectMemory)
    .where(
      and(
        eq(projectMemory.organizationId, organizationId),
        eq(projectMemory.scope, 'project'),
        eq(projectMemory.status, 'active'),
        inArray(projectMemory.kind, [...DECISION_KINDS]),
        visible
      )
    )
    .orderBy(...(embedded ? [sql`${relevance} desc nulls last`] : []), desc(projectMemory.updatedAt))
    .limit(DECISION_CANDIDATES)

  const [notes, logged] = await Promise.all([
    notesFound,
    sharedDecisions(organizationId, scopes.map((scope) => scope.projectId), { standing: 'confirmed', limit: DECISION_CANDIDATES, near: embedded }),
  ])
  const candidates: Candidate[] = [
    ...logged.map(({ id, projectId, statement, appliesTo, reason, replacedFor, day, relevance: near }) => ({
      near,
      found: {
        projectId,
        kind: 'decision' as const,
        decisionId: id,
        content: [...(appliesTo ? [`${appliesTo}:`] : []), statement, ...replacedFor.map((part) => (part ? `(${part}: replaced since)` : '(replaced in part since)'))].join(' '),
        reason,
        confirmed: true,
        verification: 'user_confirmed' as const,
        evidence: [],
        updatedAt: new Date(day),
        restrictedFolderIds: null,
      },
    })),
    ...notes.map((row) => ({
      near: embedded && row.embeddingModel === embedded.fingerprint && row.relevance !== null ? Number(row.relevance) : null,
      found: {
        projectId: String(row.projectId),
        kind: row.kind,
        decisionId: null,
        content: row.content,
        reason: null,
        confirmed: isConfirmedMemory(row),
        verification: row.verification,
        evidence: row.evidence ?? [],
        updatedAt: new Date(row.updatedAt),
        restrictedFolderIds: row.restrictedFolderIds && row.restrictedFolderIds.length > 0 ? [...row.restrictedFolderIds] : null,
      },
    })),
  ]
  const asked = contentTokens(question, normalizeContentGerman)
  const fused = fuseHybridRelevance(
    candidates.map(({ near }) => near),
    candidates.map(({ found }) => jaccardSimilarity(asked, contentTokens([found.content, found.reason].filter(Boolean).join(' '), normalizeContentGerman)))
  )
  const found = candidates
    .map((candidate, index) => ({ found: candidate.found, score: fused[index] }))
    .filter((entry): entry is { found: FoundDecision; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.found)
  const clearance = new Map(scopes.map((scope) => [scope.projectId, scope.readableFolderIds]))
  return withServedEvidence(organizationId, found, {
    reader: SCREENED_ONLY,
    clearanceIn: (projectId) => clearance.get(projectId) ?? [],
  })
}
