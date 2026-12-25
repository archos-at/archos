import 'server-only'
import { and, eq, inArray, or, sql } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { projectDecisionReplacements, projectDecisions } from '@/lib/db/schema/project-decisions'
import { withTenant } from '@/lib/db/tenant-context'
import { arrayLiteral } from '@/lib/projects/memory-scope'
import { ofStanding, readableBy, wasConfirmed, within, type DecisionReader, type DecisionScope } from './repository'
import type { DecisionStatus } from './vocabulary'

export interface ReplacementLink {
  decisionId: string
  replacesId: string
}
export interface LinkedRow {
  id: string
  number: number
  statement: string
  status: DecisionStatus
  confirmed: boolean
  holds: boolean
  readable: boolean
}

export async function linkedDecisions(scope: DecisionScope, ids: readonly string[], reader: DecisionReader): Promise<Map<string, LinkedRow>> {
  if (ids.length === 0) return new Map()
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({
        id: projectDecisions.id,
        number: projectDecisions.number,
        statement: projectDecisions.statement,
        status: projectDecisions.status,
        confirmed: sql<boolean>`${wasConfirmed}`,
        holds: sql<boolean>`${ofStanding('confirmed')}`,
        readable: sql<boolean>`${readableBy(reader)}`,
      })
      .from(projectDecisions)
      .where(and(within(scope), inArray(projectDecisions.id, [...ids])))
  )
  return new Map(rows.map((row) => [row.id, row]))
}

/** What holds at the end of the chain: the one that took its place may have been replaced since. */
const holdingInstead = async ({ organizationId, projectId }: DecisionScope, decisionIds: readonly string[]): Promise<ReplacementLink[]> => [
  ...(await getDb().execute<{ decisionId: string; replacesId: string }>(sql`
    WITH RECURSIVE confirmed AS (
      SELECT r.replaces_id, r.decision_id FROM project_decision_replacements r
      JOIN project_decisions newer ON newer.id = r.decision_id AND newer.confirmed_by IS NOT NULL
      WHERE r.organization_id = ${organizationId} AND r.project_id = ${projectId}::uuid
    ), chain AS (
      SELECT c.replaces_id AS first, c.decision_id AS next FROM confirmed c JOIN project_decisions older ON older.id = c.replaces_id AND older.confirmed_by IS NOT NULL
      WHERE c.replaces_id = ANY(${arrayLiteral([...decisionIds])}::uuid[])
      UNION SELECT chain.first, c.decision_id FROM chain JOIN confirmed c ON c.replaces_id = chain.next
    ) SELECT first AS "replacesId", next AS "decisionId" FROM chain JOIN project_decisions last ON last.id = chain.next AND last.status = 'confirmed'
    WHERE NOT EXISTS (SELECT 1 FROM confirmed c WHERE c.replaces_id = chain.next)`)),
]

export async function replacementsAround(
  scope: DecisionScope,
  decisionIds: readonly string[],
  reader: DecisionReader
): Promise<{ links: ReplacementLink[]; now: ReplacementLink[]; linked: Map<string, LinkedRow> }> {
  if (decisionIds.length === 0) return { links: [], now: [], linked: new Map() }
  const table = projectDecisionReplacements
  return withTenant({ organizationId: scope.organizationId }, async () => {
    const links = await getDb()
      .select({ decisionId: table.decisionId, replacesId: table.replacesId })
      .from(table)
      .where(
        and(
          eq(table.organizationId, scope.organizationId),
          eq(table.projectId, scope.projectId),
          or(inArray(table.decisionId, [...decisionIds]), inArray(table.replacesId, [...decisionIds]))
        )
      )
    const now = links.length === 0 ? [] : await holdingInstead(scope, decisionIds)
    const ids = [...new Set([...links, ...now].flatMap((link) => [link.decisionId, link.replacesId]))]
    if (ids.length === 0) return { links, now, linked: new Map() }
    const linked = await linkedDecisions(scope, ids, reader)
    const told = links.filter(({ decisionId, replacesId }) => {
      const newer = linked.get(decisionId)
      if (!newer || decisionIds.includes(decisionId)) return linked.has(replacesId)
      return newer.status !== 'not_decided' && (newer.confirmed || newer.readable)
    })
    return { links: told, now, linked }
  })
}
