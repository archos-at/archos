import 'server-only'
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { TakenBack } from '@/lib/autonomy/wire'
import type { DbExecutor } from '@/lib/db/executor'
import { cadChanges } from '@/lib/db/schema/cad'
import { conversations } from '@/lib/db/schema/conversations'
import { proposedChanges } from '@/lib/db/schema/proposed-changes'
import { conversationOpenToProjectReaders } from '@/lib/conversations/repository'
import { appliedModelChangeOf } from '@/lib/turn-context/workspace-block'

export const DECIDED_PROPOSAL_STATUSES = ['applied', 'partially_applied', 'dismissed'] as const
export type DecidedProposalStatus = (typeof DECIDED_PROPOSAL_STATUSES)[number]

export interface DecidedProposalRow {
  id: string
  kind: string
  /** `failed` only where it was carried out without asking and taken back by itself. */
  status: DecidedProposalStatus | 'failed'
  payload: unknown
  decidedAt: Date
  takenBack: boolean
}

const isDecidedStatus = (status: string, takenBack: TakenBack | undefined): status is DecidedProposalRow['status'] =>
  (DECIDED_PROPOSAL_STATUSES as readonly string[]).includes(status) || (status === 'failed' && takenBack === 'by_mode')

export async function listRecentDecidedProposals(
  projectId: string,
  organizationId: string,
  limit: number,
  db: DbExecutor = getDb(),
): Promise<DecidedProposalRow[]> {
  const rows = await db
    .select({
      id: proposedChanges.id,
      kind: proposedChanges.kind,
      status: proposedChanges.status,
      payload: proposedChanges.payload,
      decidedAt: proposedChanges.decidedAt,
      facts: proposedChanges.decisionFacts,
    })
    .from(proposedChanges)
    .innerJoin(
      conversations,
      and(
        eq(conversations.id, proposedChanges.originConversationId),
        eq(conversations.organizationId, proposedChanges.organizationId),
      ),
    )
    .where(
      and(
        eq(proposedChanges.organizationId, organizationId),
        eq(proposedChanges.projectId, projectId),
        or(inArray(proposedChanges.status, [...DECIDED_PROPOSAL_STATUSES]), sql`${proposedChanges.decisionFacts}->>'takenBack' = 'by_mode'`),
        isNull(conversations.deletedAt),
        conversationOpenToProjectReaders(),
      ),
    )
    .orderBy(desc(proposedChanges.decidedAt), desc(proposedChanges.id))
    .limit(limit)
  const changeIds = rows.flatMap((row) => appliedModelChangeOf(row.kind, row.payload) ?? [])
  const takenBack = await modelChangesTakenBack(projectId, organizationId, changeIds, db)
  return rows.flatMap((row) =>
    isDecidedStatus(row.status, row.facts?.takenBack) && row.decidedAt
      ? [
          {
            id: String(row.id),
            kind: String(row.kind),
            status: row.status,
            payload: row.payload,
            decidedAt: new Date(row.decidedAt),
            takenBack: Boolean(row.facts?.takenBack) || takenBack.has(appliedModelChangeOf(row.kind, row.payload) ?? ''),
          },
        ]
      : [],
  )
}

async function modelChangesTakenBack(
  projectId: string,
  organizationId: string,
  changeIds: readonly string[],
  db: DbExecutor,
): Promise<ReadonlySet<string>> {
  if (changeIds.length === 0) return new Set()
  const reverts = await db
    .select({ changeId: cadChanges.revertOf })
    .from(cadChanges)
    .where(
      and(
        eq(cadChanges.organizationId, organizationId),
        eq(cadChanges.projectId, projectId),
        inArray(cadChanges.revertOf, [...changeIds]),
        eq(cadChanges.status, 'applied'),
      ),
    )
  return new Set(reverts.flatMap(({ changeId }) => changeId ?? []))
}
