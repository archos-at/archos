import 'server-only'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { elementsIn } from '@/lib/cad/change-selection'
import { rowsWritten } from '@/lib/cad/change-title'
import { getDb } from '@/lib/db'
import type { DbExecutor } from '@/lib/db/executor'
import { cadChanges } from '@/lib/db/schema/cad'
import { conversations } from '@/lib/db/schema/conversations'
import { proposedChanges } from '@/lib/db/schema/proposed-changes'
import { conversationOpenToProjectReaders } from '@/lib/conversations/repository'
import { appliedModelChangeOf } from '@/lib/turn-context/workspace-block'

export const DECIDED_PROPOSAL_STATUSES = ['applied', 'partially_applied', 'dismissed'] as const
export type DecidedProposalStatus = (typeof DECIDED_PROPOSAL_STATUSES)[number]

/** The model change an accepted proposal applied: how many elements it wrote then, and when it was taken back, if it was. */
export interface AppliedModelChange {
  elements: number
  takenBackAt: Date | null
}

export interface DecidedProposalRow {
  id: string
  kind: string
  status: DecidedProposalStatus
  payload: unknown
  decidedAt: Date
  modelChange: AppliedModelChange | null
}

const isDecidedStatus = (status: string): status is DecidedProposalStatus =>
  (DECIDED_PROPOSAL_STATUSES as readonly string[]).includes(status)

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
        inArray(proposedChanges.status, [...DECIDED_PROPOSAL_STATUSES]),
        isNull(conversations.deletedAt),
        conversationOpenToProjectReaders(),
      ),
    )
    .orderBy(desc(proposedChanges.decidedAt), desc(proposedChanges.id))
    .limit(limit)
  const changeIds = rows.flatMap((row) => appliedModelChangeOf(row.kind, row.payload) ?? [])
  const modelChanges = await appliedModelChanges(projectId, organizationId, changeIds, db)
  return rows.flatMap((row) =>
    isDecidedStatus(row.status) && row.decidedAt
      ? [
          {
            id: String(row.id),
            kind: String(row.kind),
            status: row.status,
            payload: row.payload,
            decidedAt: new Date(row.decidedAt),
            modelChange: modelChanges.get(appliedModelChangeOf(row.kind, row.payload) ?? '') ?? null,
          },
        ]
      : [],
  )
}

const takeBack = alias(cadChanges, 'take_back')

const earlierOf = (one: Date | null, other: Date | null): Date | null => (one && (!other || one < other) ? one : other)

async function appliedModelChanges(
  projectId: string,
  organizationId: string,
  changeIds: readonly string[],
  db: DbExecutor,
): Promise<ReadonlyMap<string, AppliedModelChange>> {
  if (changeIds.length === 0) return new Map()
  const rows = await db
    .select({
      id: cadChanges.id,
      changes: cadChanges.changes,
      leftOutRows: cadChanges.leftOutRows,
      takenBackAt: takeBack.finishedAt,
      takeBackMadeAt: takeBack.createdAt,
    })
    .from(cadChanges)
    .leftJoin(
      takeBack,
      and(
        eq(takeBack.revertOf, cadChanges.id),
        eq(takeBack.organizationId, cadChanges.organizationId),
        eq(takeBack.projectId, cadChanges.projectId),
        eq(takeBack.status, 'applied'),
      ),
    )
    .where(
      and(
        eq(cadChanges.organizationId, organizationId),
        eq(cadChanges.projectId, projectId),
        inArray(cadChanges.id, [...changeIds]),
      ),
    )
  const known = new Map<string, AppliedModelChange>()
  for (const row of rows) {
    const at = row.takenBackAt ?? row.takeBackMadeAt
    known.set(row.id, {
      elements: elementsIn(rowsWritten({ changes: row.changes ?? [], leftOutRows: row.leftOutRows ?? [] })),
      takenBackAt: earlierOf(known.get(row.id)?.takenBackAt ?? null, at ? new Date(at) : null),
    })
  }
  return known
}
