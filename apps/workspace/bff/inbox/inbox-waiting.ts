import 'server-only'
import { ConflictError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { InboxItem } from '@/lib/db/schema/inbox'
import { listUnansweredGuests, type UnansweredGuest } from '@/lib/drawing-reviews/unanswered-guests'
import { publishToUser } from '@/lib/events/bus'
import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import { decisionsAwaitedBy, remindOfDecision, type Awaited } from '@/lib/project-decisions/reminders'
import { decisionHref } from '@/lib/project-decisions/href'
import type { RemindDecisionRequest } from '@/lib/project-decisions/wire'
import { listProjectNamesInOrg } from '@/lib/projects/repository'
import { enqueueInboxPushes } from '@/lib/push/enqueue'
import { resolvePeople } from '@/lib/sharing/directory'
import { findOpenAskedBy, listOpenAskedBy, remindOfAsked } from './inbox-asked'
import { toItemView } from './inbox-item-view'
import { visibleInboxTypes } from './registry'
import { isCollaborationEnabled, isDecisionLogEnabled } from '@/lib/authz/feature-flags'
import { resolveTargets } from './inbox-target-access'
import type { InboxItemView, WaitingOnResponse, WaitingOnView } from './types'

const NO_ANSWERS = { writable: new Set<string>(), wakesOn: false }

const typesOf = (session: AuthorizedSession) => visibleInboxTypes(isCollaborationEnabled(session), isDecisionLogEnabled(session))

/** What the person asked of others and has no answer to yet. Only what they can still open themselves is in it. */
export async function listWaitingOn(session: AuthorizedSession): Promise<WaitingOnResponse> {
  const [inboxRows, guests, decisions] = await Promise.all([
    listOpenAskedBy(session.organizationId, session.userId, typesOf(session)),
    listUnansweredGuests(session.organizationId, session.userId),
    decisionsAwaitedBy(session),
  ])
  const guestRows = guests.map((guest) => guestRow(session, guest))
  const rows = [...inboxRows.filter((row) => row.type !== ONE_FOR_ALL), ...decisions.map((decision) => decisionRow(session, decision))]
  const all = [...rows, ...guestRows]
  const targets = await resolveTargets(session, all)
  const projectIds = [...new Set([...targets.values()].flatMap((access) => (access?.projectId ? [access.projectId] : [])))]
  const [people, projectNames] = await Promise.all([
    resolvePeople(session.organizationId, [...new Set(rows.map((row) => row.recipientUserId))]),
    listProjectNamesInOrg(session.organizationId, projectIds),
  ])
  const today = calendarDayIn(OFFICE_TIME_ZONE, new Date())
  const decisionHrefs = new Map(decisions.map((decision) => [decision.id, decisionHref(decision.projectId, decision)]))
  const asked = new Map<string, WaitingOnView>()
  const add = (row: InboxItem, person: WaitingOnView['people'][number], external: boolean): void => {
    const view = toItemView(row, targets, new Map(), new Set(), NO_ANSWERS, projectNames)
    if (!view.href) return
    const known = asked.get(row.groupKey)
    if (known) {
      known.people.push(person)
      known.canRemind ||= mayRemind(row, external, today)
      return
    }
    asked.set(row.groupKey, { ...waitingView(row, view, person, external, today), ...(row.type === ONE_FOR_ALL && { href: decisionHrefs.get(row.id) }) })
  }
  for (const row of rows) add(row, { userId: row.recipientUserId, name: people.get(row.recipientUserId)?.name ?? null, promisedFor: promisedFor(row) }, false)
  guests.forEach((guest, index) => add(guestRows[index], { userId: guest.personId, name: guest.name }, true))
  return { waiting: [...asked.values()].sort(longestWaitFirst) }
}

function waitingView(row: InboxItem, view: InboxItemView, person: WaitingOnView['people'][number], external: boolean, today: string): WaitingOnView {
  const remindedOn = typeof row.payload?.remindedOn === 'string' ? row.payload.remindedOn : null
  return {
    id: row.id,
    type: view.type,
    subject: view.subject,
    related: view.related,
    excerpt: view.excerpt,
    href: view.href as string,
    projectId: view.projectId ?? null,
    projectName: view.projectName ?? null,
    dueOn: view.dueOn ?? null,
    since: (row.askedAt ?? row.createdAt).toISOString(),
    people: [person],
    external,
    remindedOn,
    canRemind: mayRemind(row, external, today),
  }
}

/** The day the one who was asked said they will get to it: what they put off, told to the one who waits. */
const promisedFor = (row: InboxItem): string | null => (row.snoozedUntil && row.snoozedUntil.getTime() > Date.now() ? row.snoozedUntil.toISOString() : null)

const mayRemind = (row: InboxItem, external: boolean, today: string): boolean => !external && row.payload?.remindedOn !== today && promisedFor(row) === null

function longestWaitFirst(a: WaitingOnView, b: WaitingOnView): number {
  if (a.dueOn !== b.dueOn) return (a.dueOn ?? '9999') < (b.dueOn ?? '9999') ? -1 : 1
  return a.since < b.since ? -1 : 1
}

const ONE_FOR_ALL = 'decision.confirm_requested'

function decisionRow(session: AuthorizedSession, decision: Awaited): InboxItem {
  return {
    ...rowOf(session, ONE_FOR_ALL, decision.createdAt),
    id: decision.id,
    recipientUserId: decision.askedUserId,
    resourceType: 'project',
    resourceId: decision.projectId,
    anchorId: decision.id,
    groupKey: `decision:${decision.id}`,
    payload: {
      excerpt: decision.statement,
      ...(decision.remindedAt && { remindedOn: calendarDayIn(OFFICE_TIME_ZONE, decision.remindedAt) }),
    },
    snoozedUntil: decision.promisedFor,
  }
}

/** A guest has no inbox, so what is asked of one is read from the round itself. */
function guestRow(session: AuthorizedSession, guest: UnansweredGuest): InboxItem {
  return {
    ...rowOf(session, 'drawing_review.response_requested', guest.startedAt),
    id: guest.reviewId,
    recipientUserId: guest.personId,
    resourceType: 'document',
    resourceId: guest.documentId,
    anchorId: guest.reviewId,
    groupKey: `guests:${guest.reviewId}`,
    payload: { subject: guest.documentName, excerpt: guest.note, dueOn: guest.dueOn },
  }
}

const rowOf = (session: AuthorizedSession, type: InboxItem['type'], askedAt: Date) => ({
  organizationId: session.organizationId,
  type,
  actorUserId: session.userId,
  askedBy: session.userId,
  askedAt,
  matterKey: null,
  actionable: true,
  count: 1,
  createdAt: askedAt,
  updatedAt: askedAt,
  readAt: null,
  resolvedAt: null,
  archivedAt: null,
  inertAt: null,
  snoozedUntil: null,
})

export async function remindWaitingOn(session: AuthorizedSession, itemId: string, given: RemindDecisionRequest = {}): Promise<{ reminded: number }> {
  const row = await findOpenAskedBy(session.organizationId, session.userId, itemId, typesOf(session))
  if (!row || row.type === ONE_FOR_ALL) {
    const reminded = await remindOfDecision(session, itemId, given)
    if (reminded) return reminded
    throw new NotFoundError()
  }
  if (given.note) throw new UnprocessableError('Only the reminder of a decision takes a note.', { field: 'note' })
  const targets = await resolveTargets(session, [row])
  if (![...targets.values()].some(Boolean)) throw new NotFoundError()
  const reminded = await remindOfAsked(session.organizationId, session.userId, row.groupKey, calendarDayIn(OFFICE_TIME_ZONE, new Date()))
  if (reminded.length === 0) throw new ConflictError('They were already reminded of this today.')
  await enqueueInboxPushes(reminded)
  await Promise.all(reminded.map((one) => publishToUser(one.recipientUserId, { kind: 'inbox.changed', pending: -1 })))
  return { reminded: reminded.length }
}
