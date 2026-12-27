/**
 * @vitest-environment node
 */
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('./inbox-asked', () => ({ listOpenAskedBy: vi.fn(), findOpenAskedBy: vi.fn(), remindOfAsked: vi.fn() }))
vi.mock('@/lib/project-decisions/reminders', () => ({ decisionsAwaitedBy: vi.fn(async () => []), remindOfDecision: vi.fn() }))
vi.mock('@/lib/drawing-reviews/unanswered-guests', () => ({ listUnansweredGuests: vi.fn(async () => []) }))
vi.mock('./inbox-target-access', async (importOriginal) => ({ ...(await importOriginal<typeof import('./inbox-target-access')>()), resolveTargets: vi.fn() }))
vi.mock('@/lib/projects/repository', () => ({ listProjectNamesInOrg: vi.fn(async () => new Map()) }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: vi.fn(async (_org: string, ids: string[]) => new Map(ids.map((id) => [id, { userId: id, name: id.toUpperCase() }]))) }))
vi.mock('@/lib/events/bus', () => ({ publishToUser: vi.fn() }))
vi.mock('@/lib/push/enqueue', () => ({ enqueueInboxPushes: vi.fn() }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCollaborationEnabled: () => true, isDecisionLogEnabled: () => true }))

import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import { findOpenAskedBy, listOpenAskedBy, remindOfAsked } from './inbox-asked'
import { resolveTargets, targetKey } from './inbox-target-access'
import { decisionsAwaitedBy, remindOfDecision } from '@/lib/project-decisions/reminders'
import { listWaitingOn, remindWaitingOn } from './inbox-waiting'
import { reachable, row, session } from './service.fixtures'

const HOUR = 3_600_000
const request = (id: string, recipientUserId: string, overrides: Parameters<typeof row>[0] = {}) =>
  row({ id, recipientUserId, type: 'annotation.assigned_to_you', resourceType: 'document', resourceId: 'd1', groupKey: 'g1', actionable: true, askedBy: session.userId, askedAt: new Date(), ...overrides })
const answered = (rows: ReturnType<typeof request>[]): void => {
  vi.mocked(listOpenAskedBy).mockResolvedValue(rows)
  vi.mocked(resolveTargets).mockResolvedValue(new Map(rows.map((one) => [targetKey(one.resourceType, one.resourceId), { ...reachable, projectId: 'proj_1', locator: null, deepLink: () => '/app/projects/proj_1' }])) as never)
}

beforeEach(() => vi.clearAllMocks())

it('reads only what the caller asked in their own organization', async () => {
  answered([])
  await listWaitingOn(session)
  expect(listOpenAskedBy).toHaveBeenCalledWith(session.organizationId, session.userId, expect.any(Array))
})

it('tells the one who waits the day the other one named, and offers no reminder before it', async () => {
  const until = new Date(Date.now() + 48 * HOUR)
  answered([request('a', 'jakob', { snoozedUntil: until })])
  const { waiting } = await listWaitingOn(session)
  expect(waiting).toMatchObject([{ people: [{ userId: 'jakob', name: 'JAKOB', promisedFor: until.toISOString() }], canRemind: false }])
})

it('lets one be reminded while someone asked with them named no day', async () => {
  answered([request('a', 'jakob', { snoozedUntil: new Date(Date.now() + HOUR) }), request('b', 'anna')])
  const { waiting } = await listWaitingOn(session)
  expect(waiting).toHaveLength(1)
  expect(waiting[0]).toMatchObject({ canRemind: true, people: [{ userId: 'jakob' }, { userId: 'anna', promisedFor: null }] })
})

it('asks again at most once a day, and a day that has passed is no promise', async () => {
  const today = calendarDayIn(OFFICE_TIME_ZONE, new Date())
  answered([request('a', 'jakob', { snoozedUntil: new Date(Date.now() - HOUR) }), request('b', 'anna', { groupKey: 'g2', payload: { remindedOn: today } })])
  const { waiting } = await listWaitingOn(session)
  expect(waiting.map((entry) => [entry.id, entry.canRemind, entry.people[0]?.promisedFor])).toEqual([['a', true, null], ['b', false, null]])
})

it('lists each decision that waits with its sentence, not the one entry that gathers them for whoever is asked', async () => {
  const today = calendarDayIn(OFFICE_TIME_ZONE, new Date())
  const decision = { projectId: 'p1', askedUserId: 'jakob', createdAt: new Date(Date.now() - 48 * HOUR), remindedAt: null, promisedFor: null }
  answered([request('gathered', 'jakob', { type: 'decision.confirm_requested', resourceType: 'project', resourceId: 'p1' })])
  vi.mocked(decisionsAwaitedBy).mockResolvedValue([
    { ...decision, id: 'dec-1', number: 12, folder: 'Dach', statement: 'Attika 1,10 m' },
    { ...decision, id: 'dec-2', number: 13, folder: null, statement: 'Sockel in Beton', remindedAt: new Date() },
  ])
  const { waiting } = await listWaitingOn(session)
  expect(waiting.map(({ id, excerpt, canRemind, remindedOn }) => [id, excerpt, canRemind, remindedOn])).toEqual([
    ['dec-1', 'Attika 1,10 m', true, null],
    ['dec-2', 'Sockel in Beton', false, today],
  ])
  expect(waiting[0]).toMatchObject({ href: '/app/projects/p1/files/decisions/Dach/12', people: [{ name: 'JAKOB' }] })
})

it('reminds of a decision by its own id, and knows no other', async () => {
  vi.mocked(remindOfDecision).mockResolvedValueOnce({ reminded: 1 }).mockResolvedValueOnce(null)
  expect(await remindWaitingOn(session, 'dec-1')).toEqual({ reminded: 1 })
  await expect(remindWaitingOn(session, 'elsewhere')).rejects.toMatchObject({ status: 404 })
})

it('passes the note on with the decision, and refuses one nobody would read', async () => {
  vi.mocked(remindOfDecision).mockResolvedValueOnce({ reminded: 1 })
  await remindWaitingOn(session, 'dec-1', { note: 'Der Tischler bestellt am Montag' })
  expect(remindOfDecision).toHaveBeenLastCalledWith(session, 'dec-1', { note: 'Der Tischler bestellt am Montag' })
  vi.mocked(findOpenAskedBy).mockResolvedValueOnce(request('a', 'jakob'))
  await expect(remindWaitingOn(session, 'a', { note: 'Bitte heute' })).rejects.toMatchObject({ status: 422 })
  expect(remindOfAsked).not.toHaveBeenCalled()
})
