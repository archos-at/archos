import 'server-only'
import { and, eq, inArray, ne, or } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import type { DbTransaction } from '@/lib/db/executor'
import { projectDecisionPairs as pairs, projectDecisions } from '@/lib/db/schema/project-decisions'
import { withTenant } from '@/lib/db/tenant-context'
import { ofStanding, readableBy, within, type DecisionReader, type DecisionScope } from './reach'

export class NothingBesideError extends Error {}

export interface BesideChange {
  readonly beside: readonly string[]
  readonly reader: DecisionReader
  /** The whole list, so that what it leaves out goes. False: only more of them. */
  readonly whole: boolean
}

const inScope = ({ organizationId, projectId }: DecisionScope) => and(eq(pairs.organizationId, organizationId), eq(pairs.projectId, projectId))
const pairOf = (one: string, other: string) => (one < other ? { decisionId: one, besideId: other } : { decisionId: other, besideId: one })

/** A decision this reader may not read stays beside it: they were never shown it, so leaving it out says nothing. */
export async function setBesideIn(tx: DbTransaction, scope: DecisionScope, decisionId: string, { beside, reader, whole }: BesideChange): Promise<string[]> {
  const known = await tx
    .select({ id: projectDecisions.id })
    .from(pairs)
    .innerJoin(projectDecisions, or(eq(projectDecisions.id, pairs.decisionId), eq(projectDecisions.id, pairs.besideId)))
    .where(and(inScope(scope), or(eq(pairs.decisionId, decisionId), eq(pairs.besideId, decisionId)), ne(projectDecisions.id, decisionId), readableBy(reader)))
  const earlier = known.map(({ id }) => id)
  const over = whole ? earlier.filter((id) => !beside.includes(id)) : []
  for (const { decisionId: first, besideId } of over.map((id) => pairOf(decisionId, id))) {
    await tx.delete(pairs).where(and(inScope(scope), eq(pairs.decisionId, first), eq(pairs.besideId, besideId)))
  }
  const added = beside.filter((id) => !earlier.includes(id))
  if (added.length === 0) return earlier
  const holding = await tx
    .select({ id: projectDecisions.id })
    .from(projectDecisions)
    .where(and(within(scope), inArray(projectDecisions.id, added), ne(projectDecisions.id, decisionId), readableBy(reader), ofStanding('confirmed')))
  if (holding.length !== new Set(added).size) throw new NothingBesideError()
  await tx.insert(pairs).values(added.map((id) => ({ ...scope, ...pairOf(decisionId, id) })))
  return earlier
}

export interface BesideLink {
  readonly decisionId: string
  readonly besideId: string
}

/** Each pair from both sides, for whichever of the two was asked about. */
export async function besideOf(scope: DecisionScope, decisionIds: readonly string[]): Promise<BesideLink[]> {
  if (decisionIds.length === 0) return []
  const asked = new Set(decisionIds)
  const rows = await withTenant({ organizationId: scope.organizationId }, () =>
    getDb()
      .select({ decisionId: pairs.decisionId, besideId: pairs.besideId })
      .from(pairs)
      .where(and(inScope(scope), or(inArray(pairs.decisionId, [...asked]), inArray(pairs.besideId, [...asked]))))
  )
  return rows.flatMap((pair) => [pair, { decisionId: pair.besideId, besideId: pair.decisionId }]).filter(({ decisionId }) => asked.has(decisionId))
}
