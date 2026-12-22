import 'server-only'
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { proposedChanges } from '@/lib/db/schema/proposed-changes'
import { workModes, type WorkModeRow } from '@/lib/db/schema/work-modes'
import { withTenant } from '@/lib/db/tenant-context'
import type { PastDecision } from './decide'
import type { WorkMode } from './wire'

export interface ModeOwner {
  organizationId: string
  userId: string
}

export async function findWorkMode(owner: ModeOwner): Promise<WorkModeRow | null> {
  const [row] = await withTenant(owner, () =>
    getDb()
      .select()
      .from(workModes)
      .where(and(eq(workModes.organizationId, owner.organizationId), eq(workModes.userId, owner.userId)))
      .limit(1)
  )
  return row ?? null
}

export async function saveWorkMode({ organizationId, userId }: ModeOwner, mode: WorkMode, since = new Date()): Promise<void> {
  await withTenant({ organizationId, userId }, () =>
    getDb()
      .insert(workModes)
      .values({ organizationId, userId, mode, since })
      .onConflictDoUpdate({ target: [workModes.organizationId, workModes.userId], set: { mode, since } })
  )
}

const REMEMBERED = 200

/** What was decided in this conversation for this person since they last set their mode, newest first. */
export async function listPastDecisions({ organizationId, userId }: ModeOwner, conversationId: string, since: Date): Promise<PastDecision[]> {
  const rows = await withTenant({ organizationId, userId }, () =>
    getDb()
      .select({
        operation: sql<string>`${proposedChanges.payload}->>'operation'`,
        through: proposedChanges.decisionSource,
        facts: proposedChanges.decisionFacts,
      })
      .from(proposedChanges)
      .where(
        and(
          eq(proposedChanges.organizationId, organizationId),
          eq(proposedChanges.originConversationId, conversationId),
          eq(proposedChanges.onBehalfOf, userId),
          eq(proposedChanges.kind, 'operation'),
          inArray(proposedChanges.status, ['applied', 'partially_applied', 'failed']),
          gte(proposedChanges.decidedAt, since)
        )
      )
      .orderBy(desc(proposedChanges.decidedAt), desc(proposedChanges.id))
      .limit(REMEMBERED)
  )
  return rows.map(({ operation, through, facts }) => ({ operation, through, measured: facts?.measured, takenBack: facts?.takenBack }))
}
