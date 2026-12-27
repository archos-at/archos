import 'server-only'
import { and, eq, isNotNull, ne, or, sql, type SQL } from 'drizzle-orm'
import { isNotTrue } from '@/lib/db/predicates'
import { projectDecisions } from '@/lib/db/schema/project-decisions'
import type { DecisionStanding } from './vocabulary'

export interface DecisionScope {
  readonly organizationId: string
  readonly projectId: string
}

export interface DecisionReader {
  readonly userId: string | null
  readonly leads: boolean
}

export const within = ({ organizationId, projectId }: DecisionScope) =>
  and(eq(projectDecisions.organizationId, organizationId), eq(projectDecisions.projectId, projectId))!

const namedIn = (userId: string | null): SQL =>
  userId === null ? sql`false` : sql`${userId} IN (${projectDecisions.createdBy}, ${projectDecisions.writtenBy}, coalesce(${projectDecisions.askedUserId}, ''), coalesce(${projectDecisions.decidedByUserId}, ''), coalesce(${projectDecisions.confirmedBy}, ''), coalesce(${projectDecisions.overAskedUserId}, ''))`

const readsInternal = (reader: DecisionReader): SQL =>
  or(eq(projectDecisions.internal, false), namedIn(reader.userId))!

export const readableBy = (reader: DecisionReader): SQL =>
  and(readsInternal(reader), reader.leads ? undefined : or(ne(projectDecisions.status, 'not_decided'), namedIn(reader.userId)))!

export const wasConfirmed = isNotNull(projectDecisions.confirmedBy)

export const isReplaced = sql<boolean>`(${projectDecisions.status} = 'confirmed' AND EXISTS (
  SELECT 1 FROM project_decision_replacements r JOIN project_decisions newer ON newer.id = r.decision_id
  WHERE r.replaces_id = ${projectDecisions.id} AND newer.confirmed_by IS NOT NULL))`

export const ofStanding = (wanted: DecisionStanding): SQL =>
  wanted === 'replaced'
    ? isReplaced
    : wanted === 'confirmed'
      ? and(eq(projectDecisions.status, 'confirmed'), isNotTrue(isReplaced))!
      : eq(projectDecisions.status, wanted)

const asked = (userId: string): SQL =>
  and(eq(projectDecisions.status, 'unconfirmed'), sql`CASE WHEN ${projectDecisions.returnedAt} IS NULL THEN ${projectDecisions.askedUserId} ELSE ${projectDecisions.writtenBy} END = ${userId}`)!

export const waitingFor = (userId: string): SQL => or(asked(userId), and(eq(projectDecisions.overAskedUserId, userId), ofStanding('confirmed')))!
