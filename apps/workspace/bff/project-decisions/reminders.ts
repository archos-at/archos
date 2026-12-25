import 'server-only'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isDecisionLogEnabled } from '@/lib/authz/feature-flags'
import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import { deskOf, movedOn, waitedFor, waitsForAnother } from './desk'
import { keepAskedOf, onReminded, promisesAcross, promisesIn } from './notices'
import { findDecision } from './repository'
import { DECISION_REFUSAL } from './vocabulary'
import { listAwaitedOf, markReminded, projectOfDecision, type AwaitedDecision } from './waiting-repository'
import type { RemindDecisionRequest } from './wire'

export type Awaited = AwaitedDecision & { promisedFor: Date | null }

/** What this person wrote down and waits for. Whether they still open the project is for the caller to check. */
export async function decisionsAwaitedBy(session: AuthorizedSession): Promise<Awaited[]> {
  if (!isDecisionLogEnabled(session)) return []
  const { organizationId, userId } = session
  const rows = await listAwaitedOf(organizationId, userId)
  const promises = await promisesAcross(organizationId, [...new Set(rows.map((row) => row.projectId))])
  return rows.map((row) => ({ ...row, promisedFor: promises.get(`${row.projectId}:${row.askedUserId}`) ?? null }))
}

/** Asks the one person again, at most once a day, whoever does it. Null where no decision has that id. */
export async function remindOfDecision(session: AuthorizedSession, decisionId: string, { note }: RemindDecisionRequest = {}): Promise<{ reminded: number } | null> {
  const projectId = await projectOfDecision(session.organizationId, decisionId)
  if (!projectId) return null
  const desk = await deskOf(session, projectId, 'write')
  const row = await findDecision(desk.scope, decisionId, desk.reader)
  if (!row) throw new NotFoundError()
  if (row.status !== 'unconfirmed') throw new ConflictError('Nobody has to confirm this decision any more.', { reason: DECISION_REFUSAL.notWaiting })
  if (!waitsForAnother(row, desk)) throw new ForbiddenError('Whoever recorded a decision or leads the project reminds the person it waits for.', { reason: DECISION_REFUSAL.notYoursToRemind })
  if (row.returnedAt !== null && !note) {
    throw new ConflictError('The person asked said that they know nothing of it. Ask them again only with a `note` that says where it comes from.', { reason: DECISION_REFUSAL.moved })
  }
  if (row.returnedAt === null && (await promisesIn(desk.scope)).has(row.askedUserId ?? '')) {
    throw new ConflictError('The person asked already named the day they get to it.', { reason: DECISION_REFUSAL.answerPromised })
  }
  if (!(await markReminded(row, calendarDayIn(OFFICE_TIME_ZONE, new Date()), OFFICE_TIME_ZONE))) {
    const now = await findDecision(desk.scope, decisionId, desk.reader)
    if (!now || waitedFor(now) !== waitedFor(row)) throw movedOn()
    throw new ConflictError('They were already reminded of this today.', { reason: DECISION_REFUSAL.remindedToday })
  }
  await onReminded(row, session.userId, note)
  if (row.returnedAt !== null) await keepAskedOf(desk.scope, row.writtenBy)
  return { reminded: 1 }
}
