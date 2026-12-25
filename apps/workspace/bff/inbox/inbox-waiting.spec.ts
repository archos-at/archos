/**
 * @vitest-environment node
 */
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('./inbox-asked', () => ({ listOpenAskedBy: vi.fn(), findOpenAskedBy: vi.fn(), remindOfAsked: vi.fn() }))
vi.mock('@/lib/drawing-reviews/unanswered-guests', () => ({ listUnansweredGuests: vi.fn(async () => []) }))
vi.mock('./inbox-target-access', async (importOriginal) => ({ ...(await importOriginal<typeof import('./inbox-target-access')>()), resolveTargets: vi.fn() }))
vi.mock('@/lib/projects/repository', () => ({ listProjectNamesInOrg: vi.fn(async () => new Map()) }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: vi.fn(async (_org: string, ids: string[]) => new Map(ids.map((id) => [id, { userId: id, name: id.toUpperCase() }]))) }))
vi.mock('@/lib/events/bus', () => ({ publishToUser: vi.fn() }))
vi.mock('@/lib/push/enqueue', () => ({ enqueueInboxPushes: vi.fn() }))
vi.mock('@/lib/authz/feature-flags', () => ({ isCollaborationEnabled: () => true }))

import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import { listOpenAskedBy } from './inbox-asked'
import { resolveTargets, targetKey } from './inbox-target-access'
import { listWaitingOn } from './inbox-waiting'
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
