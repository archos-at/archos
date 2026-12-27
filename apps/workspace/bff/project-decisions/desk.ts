import 'server-only'
import { callDecisionSource, requirePersonDecision } from '@/lib/agent-api/person-decision'
import { ConflictError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'
import { FEATURE_FLAGS, isDecisionLogEnabled } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { ProjectDecisionRow } from '@/lib/db/schema/project-decisions'
import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import type { DirectoryPerson } from '@/lib/sharing/types'
import type { DecisionReader, DecisionScope } from './reach'
import type { DecisionActor, StandingDecision } from './repository'
import { DECISION_REFUSAL } from './vocabulary'
import type { DecisionView } from './wire'

export type Directory = ReadonlyMap<string, DirectoryPerson>

export interface Desk {
  readonly session: AuthorizedSession
  readonly scope: DecisionScope
  readonly reader: DecisionReader
  readonly closed: boolean
  readonly writes: boolean
}

export const nameOf = (directory: Directory, userId: string | null): string | null => (userId ? (directory.get(userId)?.name ?? null) : null)

export async function deskOf(session: AuthorizedSession, projectId: string, need: 'read' | 'write' | 'answer'): Promise<Desk> {
  if (!isDecisionLogEnabled(session)) throw new FeatureDisabledError(FEATURE_FLAGS.decisionLog)
  const access = await requireProjectAccess(session, projectId, need === 'write' ? DOCUMENT_WRITE_PERMISSIONS : 'project:view')
  if (need === 'answer') {
    if (access.closed) await requireProjectAccess(session, projectId, DOCUMENT_WRITE_PERMISSIONS)
    requirePersonDecision('Confirming, passing on or denying a decision')
  }
  const { organizationId, userId } = session
  return {
    session,
    scope: { organizationId, projectId },
    reader: {
      userId,
      leads: access.role === 'project-admin',
    },
    closed: access.closed,
    writes: !access.closed && access.role !== 'project-viewer',
  }
}

export const actorOf = (session: AuthorizedSession): DecisionActor => ({ userId: session.userId, source: callDecisionSource() })
export const movedOn = () => new ConflictError('Somebody changed this decision a moment ago. Read it again.', { reason: DECISION_REFUSAL.moved })

export const onDay = (at: Date | null): string | null => (at ? calendarDayIn(OFFICE_TIME_ZONE, at) : null)
export const everybodysDesk = (desk: Desk): Desk => ({ ...desk, reader: { userId: null, leads: false }, closed: true, writes: false })

export const waitsForAnother = (row: ProjectDecisionRow, { reader, writes }: Desk): boolean =>
  writes && row.status === 'unconfirmed' && row.askedUserId !== reader.userId && (row.writtenBy === reader.userId || reader.leads)

export const waitedFor = (row: StandingDecision): string | null => {
  if (row.standing === 'confirmed') return row.overAskedUserId
  return row.status === 'unconfirmed' ? (row.returnedAt === null ? row.askedUserId : row.writtenBy) : null
}

export function mayOf(row: StandingDecision, { reader, closed, writes }: Desk): Omit<DecisionView['may'], 'remind'> {
  const { userId, leads } = reader
  const waits = !closed && row.status === 'unconfirmed' && (row.askedUserId === userId || leads)
  const withdraws = writes && ((row.status === 'open' && (row.createdBy === userId || leads)) || (row.status === 'unconfirmed' && row.writtenBy === userId))
  const corrects: readonly (string | null)[] = { open: [row.createdBy], unconfirmed: [row.writtenBy, row.askedUserId], confirmed: [row.confirmedBy], outdated: [], not_decided: [] }[row.status]
  const standsBehind = !closed && row.confirmedBy !== null && (row.confirmedBy === userId || row.decidedByUserId === userId || row.overAskedUserId === userId || leads)
  const correct = writes && corrects.includes(userId)
  const outdate = standsBehind && row.standing === 'confirmed'
  return {
    answer: waits,
    unsure: waits && row.returnedAt === null && row.askedUserId === userId && row.writtenBy !== userId && row.decidedByUserId !== userId,
    putRight: writes && row.returnedAt !== null && row.writtenBy === userId,
    takeBack: (!closed && row.standing === 'confirmed' && row.confirmedBy === userId) || (standsBehind && row.standing === 'outdated'),
    outdate,
    sayOver: writes && row.standing === 'confirmed' && !outdate && row.overSaidBy === null,
    stillHolds: row.overSaidBy !== null && (outdate || (!closed && row.standing === 'confirmed' && row.overSaidBy === userId)),
    withdraw: withdraws,
    correct,
    sort: writes && row.status !== 'not_decided',
    decide: writes && row.status === 'open',
    replace: (correct || (writes && leads)) && (row.status === 'unconfirmed' || row.status === 'confirmed'),
    attach: writes && row.status !== 'not_decided',
  }
}
