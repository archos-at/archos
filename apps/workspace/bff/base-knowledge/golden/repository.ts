import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { llmUsageEvents } from '@/lib/db/schema/budgets'
import { knowledgeGoldenCaseRevisions, knowledgeGoldenRunCases, knowledgeGoldenRuns } from '@/lib/db/schema/knowledge-golden'
import { knowledgeChangeRequests, knowledgeReleaseMoves } from '@/lib/db/schema/knowledge-platform'
import { knowledgeRecords, knowledgeRevisions } from '@/lib/db/schema/knowledge-records'
import { withPlatformAccess, withTenant } from '@/lib/db/tenant-context'
import type { GoldenCase, GoldenCaseResult, GoldenRunOutcome, GoldenTurnResult } from '../wire/golden-case'

const REASON = 'platform base knowledge: golden cases and runs'

export const MAX_RUN_CASES = 200

export type GoldenRunRow = typeof knowledgeGoldenRuns.$inferSelect
export type GoldenRunCaseRow = typeof knowledgeGoldenRunCases.$inferSelect

export interface StoredGoldenCase {
  recordId: string
  revisionId: string
  golden: GoldenCase
}

const keyOf = (recordId: string) => recordId.replace(/^golden_case:/, '')

function toStored(row: typeof knowledgeGoldenCaseRevisions.$inferSelect): StoredGoldenCase {
  return {
    recordId: row.recordId,
    revisionId: row.revisionId,
    golden: {
      key: keyOf(row.recordId),
      question: row.question,
      language: row.language,
      context: { ...row.context, projectName: row.context.projectName ?? null },
      expected: row.expected,
      mustNot: row.mustNot,
      followUps: row.followUps ?? [],
      tags: row.tags,
    },
  }
}

export async function releasedGoldenCases(countryId: string): Promise<StoredGoldenCase[]> {
  const rows = await withPlatformAccess(REASON, () =>
    getDb()
      .select({ body: knowledgeGoldenCaseRevisions })
      .from(knowledgeRecords)
      .innerJoin(knowledgeGoldenCaseRevisions, eq(knowledgeGoldenCaseRevisions.revisionId, knowledgeRecords.headRevisionId))
      .where(and(eq(knowledgeRecords.type, 'golden_case'), isNull(knowledgeRecords.organizationId), eq(knowledgeRecords.countryId, countryId), isNotNull(knowledgeRecords.headRevisionId)))
      .orderBy(asc(knowledgeRecords.id))
      .limit(MAX_RUN_CASES),
  )
  return rows.map((row) => toStored(row.body))
}

export async function changeRequestGoldenCases(changeRequestId: string): Promise<{ countryId: string; inPreview: boolean; cases: StoredGoldenCase[] } | null> {
  return withPlatformAccess(REASON, async () => {
    const db = getDb()
    const [request] = await db.select({ countryId: knowledgeChangeRequests.countryId }).from(knowledgeChangeRequests).where(eq(knowledgeChangeRequests.id, changeRequestId))
    if (!request) return null
    const [preview] = await db
      .select({ seq: knowledgeReleaseMoves.seq })
      .from(knowledgeReleaseMoves)
      .where(and(eq(knowledgeReleaseMoves.changeRequestId, changeRequestId), eq(knowledgeReleaseMoves.channel, 'preview')))
      .limit(1)
    const rows = await db
      .selectDistinctOn([knowledgeRevisions.recordId], { body: knowledgeGoldenCaseRevisions })
      .from(knowledgeRevisions)
      .innerJoin(knowledgeGoldenCaseRevisions, eq(knowledgeGoldenCaseRevisions.revisionId, knowledgeRevisions.revisionId))
      .where(eq(knowledgeRevisions.changeRequestId, changeRequestId))
      .orderBy(asc(knowledgeRevisions.recordId), sql`${knowledgeRevisions.createdAt} DESC`, sql`${knowledgeRevisions.revisionId} DESC`)
      .limit(MAX_RUN_CASES)
    return { countryId: request.countryId, inPreview: Boolean(preview), cases: rows.map((row) => toStored(row.body)) }
  })
}

export async function stableReleaseSeq(countryId: string): Promise<number | null> {
  const rows = await withPlatformAccess(REASON, () =>
    getDb().execute<{ seq: string | number | null }>(sql`
      SELECT max(m.seq) AS seq FROM knowledge_release_moves m JOIN knowledge_records r ON r.id = m.record_id
      WHERE m.channel = 'stable' AND r.organization_id IS NULL AND r.country_id = ${countryId}`),
  )
  const seq = rows[0]?.seq
  return seq === null || seq === undefined ? null : Number(seq)
}

export async function insertGoldenRun(input: {
  countryId: string
  changeRequestId: string | null
  askedIn: string
  startedBy: string
  releaseSeq: number | null
  cases: readonly StoredGoldenCase[]
}): Promise<string> {
  const id = randomUUID()
  await withPlatformAccess(REASON, () =>
    getDb().transaction(async (tx) => {
      await tx.insert(knowledgeGoldenRuns).values({ id, countryId: input.countryId, changeRequestId: input.changeRequestId, askedIn: input.askedIn, startedBy: input.startedBy, releaseSeq: input.releaseSeq })
      await tx.insert(knowledgeGoldenRunCases).values(input.cases.map((stored, position) => ({ runId: id, recordId: stored.recordId, revisionId: stored.revisionId, position })))
    }),
  )
  return id
}

export interface GoldenRunState {
  run: GoldenRunRow
  cases: (GoldenRunCaseRow & { golden: GoldenCase })[]
}

export async function findGoldenRun(runId: string): Promise<GoldenRunState | null> {
  return withPlatformAccess(REASON, async () => {
    const db = getDb()
    const [run] = await db.select().from(knowledgeGoldenRuns).where(eq(knowledgeGoldenRuns.id, runId))
    if (!run) return null
    const rows = await db
      .select({ entry: knowledgeGoldenRunCases, body: knowledgeGoldenCaseRevisions })
      .from(knowledgeGoldenRunCases)
      .innerJoin(knowledgeGoldenCaseRevisions, eq(knowledgeGoldenCaseRevisions.revisionId, knowledgeGoldenRunCases.revisionId))
      .where(eq(knowledgeGoldenRunCases.runId, runId))
      .orderBy(asc(knowledgeGoldenRunCases.position))
      .limit(MAX_RUN_CASES)
    return { run, cases: rows.map((row) => ({ ...row.entry, golden: toStored(row.body).golden })) }
  })
}

export async function lastGoldenRuns(): Promise<Map<string, GoldenRunOutcome>> {
  const rows = await withPlatformAccess(REASON, () =>
    getDb().execute<{ country_id: string; started_at: string; finished_at: string | null; in_preview: boolean; cases: string; settled: string; passed: string }>(sql`
      SELECT run.country_id, run.started_at, run.finished_at, run.change_request_id IS NOT NULL AS in_preview,
        count(*)::text AS cases, count(entry.settled_at)::text AS settled, count(*) FILTER (WHERE entry.passed)::text AS passed
      FROM (SELECT DISTINCT ON (country_id) * FROM knowledge_golden_runs ORDER BY country_id, started_at DESC) run
      JOIN knowledge_golden_run_cases entry ON entry.run_id = run.id
      GROUP BY run.id, run.country_id, run.started_at, run.finished_at, run.change_request_id
      LIMIT 300`),
  )
  return new Map(
    rows.map((row) => [
      row.country_id,
      {
        startedAt: new Date(row.started_at).toISOString(),
        finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
        inPreview: row.in_preview,
        cases: Number(row.cases),
        settled: Number(row.settled),
        passed: Number(row.passed),
      },
    ]),
  )
}

export async function claimCaseForAsking(runId: string, recordId: string, ask: { askId: string; conversationId: string; afterAskId: string | null }): Promise<boolean> {
  const taken = await withPlatformAccess(REASON, () =>
    getDb()
      .update(knowledgeGoldenRunCases)
      .set({ askId: ask.askId, conversationId: ask.conversationId, askedAt: new Date() })
      .where(
        and(
          eq(knowledgeGoldenRunCases.runId, runId),
          eq(knowledgeGoldenRunCases.recordId, recordId),
          isNull(knowledgeGoldenRunCases.settledAt),
          ask.afterAskId === null ? isNull(knowledgeGoldenRunCases.askId) : eq(knowledgeGoldenRunCases.askId, ask.afterAskId),
        ),
      )
      .returning({ recordId: knowledgeGoldenRunCases.recordId }),
  )
  return taken.length > 0
}

export async function settleTurn(runId: string, recordId: string, turn: GoldenTurnResult): Promise<boolean> {
  const kept = await withPlatformAccess(REASON, () =>
    getDb()
      .update(knowledgeGoldenRunCases)
      .set({ turns: sql`${knowledgeGoldenRunCases.turns} || ${JSON.stringify([turn])}::jsonb` })
      .where(
        and(
          eq(knowledgeGoldenRunCases.runId, runId),
          eq(knowledgeGoldenRunCases.recordId, recordId),
          eq(knowledgeGoldenRunCases.askId, turn.askId),
          isNull(knowledgeGoldenRunCases.settledAt),
          sql`jsonb_array_length(${knowledgeGoldenRunCases.turns}) = ${turn.turn - 1}`,
        ),
      )
      .returning({ recordId: knowledgeGoldenRunCases.recordId }),
  )
  return kept.length > 0
}

export async function settleCase(
  runId: string,
  recordId: string,
  outcome: { passed: boolean; result: GoldenCaseResult; turn?: GoldenTurnResult } | { failure: string },
): Promise<boolean> {
  const values = 'failure' in outcome ? { failure: outcome.failure.slice(0, 500) } : { passed: outcome.passed, result: outcome.result }
  const turn = 'failure' in outcome ? undefined : outcome.turn
  const settled = await withPlatformAccess(REASON, () =>
    getDb()
      .update(knowledgeGoldenRunCases)
      .set({ ...values, settledAt: new Date(), ...(turn ? { turns: sql`${knowledgeGoldenRunCases.turns} || ${JSON.stringify([turn])}::jsonb` } : {}) })
      .where(
        and(
          eq(knowledgeGoldenRunCases.runId, runId),
          eq(knowledgeGoldenRunCases.recordId, recordId),
          isNull(knowledgeGoldenRunCases.settledAt),
          ...(turn ? [eq(knowledgeGoldenRunCases.askId, turn.askId), sql`jsonb_array_length(${knowledgeGoldenRunCases.turns}) = ${turn.turn - 1}`] : []),
        ),
      )
      .returning({ recordId: knowledgeGoldenRunCases.recordId }),
  )
  return settled.length > 0
}

export async function finishGoldenRun(runId: string): Promise<void> {
  await withPlatformAccess(REASON, () =>
    getDb()
      .update(knowledgeGoldenRuns)
      .set({ finishedAt: new Date() })
      .where(and(eq(knowledgeGoldenRuns.id, runId), isNull(knowledgeGoldenRuns.finishedAt))),
  )
}

export async function goldenCaseOfConversation(conversationId: string): Promise<{ askedIn: string; golden: GoldenCase } | null> {
  const [row] = await withPlatformAccess(REASON, () =>
    getDb()
      .select({ askedIn: knowledgeGoldenRuns.askedIn, body: knowledgeGoldenCaseRevisions })
      .from(knowledgeGoldenRunCases)
      .innerJoin(knowledgeGoldenRuns, eq(knowledgeGoldenRuns.id, knowledgeGoldenRunCases.runId))
      .innerJoin(knowledgeGoldenCaseRevisions, eq(knowledgeGoldenCaseRevisions.revisionId, knowledgeGoldenRunCases.revisionId))
      .where(eq(knowledgeGoldenRunCases.conversationId, conversationId))
      .limit(1),
  )
  return row ? { askedIn: row.askedIn, golden: toStored(row.body).golden } : null
}

export interface AnswerLedger {
  agentRounds: number
  inputTokens: number
}

export async function answerLedger(organizationId: string, conversationId: string, messageId: string): Promise<AnswerLedger | null> {
  const [row] = await withTenant({ organizationId }, () =>
    getDb()
      .select({
        calls: sql<string>`count(*)`,
        agentRounds: sql<string>`count(*) filter (where ${llmUsageEvents.agentGroup} is null)`,
        inputTokens: sql<string>`coalesce(sum(${llmUsageEvents.promptTokens}), 0)`,
      })
      .from(llmUsageEvents)
      .where(and(eq(llmUsageEvents.organizationId, organizationId), eq(llmUsageEvents.conversationId, conversationId), eq(llmUsageEvents.messageId, messageId))),
  )
  if (!row || Number(row.calls) === 0) return null
  return { agentRounds: Number(row.agentRounds), inputTokens: Number(row.inputTokens) }
}

export async function ledgerCostUsd(organizationId: string, conversationIds: readonly string[]): Promise<Map<string, number>> {
  if (conversationIds.length === 0) return new Map()
  const rows = await withTenant({ organizationId }, () =>
    getDb()
      .select({ conversationId: llmUsageEvents.conversationId, cost: sql<string>`sum(${llmUsageEvents.costUsd})` })
      .from(llmUsageEvents)
      .where(and(eq(llmUsageEvents.organizationId, organizationId), inArray(llmUsageEvents.conversationId, [...conversationIds])))
      .groupBy(llmUsageEvents.conversationId),
  )
  return new Map(rows.flatMap((row) => (row.conversationId ? [[row.conversationId, Number(row.cost)] as const] : [])))
}
