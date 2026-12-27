import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/events/bus', () => ({ publishToUser: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/authz/platform', () => ({
  hasPlatformPermission: vi.fn(),
  getPlatformOrganizationId: vi.fn(),
}))
const laneScopes: string[] = []
vi.mock('@/lib/db/tenant-context', () => ({
  withTenant: vi.fn(async (scope: { organizationId: string }, fn: () => unknown) => {
    laneScopes.push(scope.organizationId)
    return await fn()
  }),
}))

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('./inbox-return', () => ({ enqueueInboxReturn: vi.fn() }))
vi.mock('./repository', () => ({
  INBOX_LIST_LIMIT: 50,
  listInboxItems: vi.fn(),
  countInboxFilters: vi.fn(async () => ({ requests: 0, news: 0, unread: 0 })),
  markAnchorItemsRead: vi.fn(),
  markInboxItemsUnread: vi.fn(),
  unarchiveInboxItem: vi.fn(),
  countInboxBadge: vi.fn(),
  markInboxItemsRead: vi.fn(),
  markAllInboxItemsRead: vi.fn(),
  archiveInboxItem: vi.fn(),
  findInboxItemForRecipient: vi.fn(async () => null),
  archiveAllInboxItems: vi.fn(),
  unarchiveInboxItemsArchivedAt: vi.fn(),
  snoozeInboxItem: vi.fn(),
  unsnoozeInboxItem: vi.fn(),
  markResourceItemsRead: vi.fn(),
  markItemsInertAnchoredOn: vi.fn(),
  markItemsInertForResource: vi.fn(),
  markItemsInertForSubjectRow: vi.fn(),
  resolveInboxItemsForTargets: vi.fn(),
  resolveOpenItemsAnchoredOn: vi.fn(),
  upsertInboxItems: vi.fn(),
}))

import { NotFoundError } from '@/lib/api/errors'
import { publishToUser } from '@/lib/events/bus'
import { getPlatformOrganizationId, hasPlatformPermission } from '@/lib/authz/platform'
import { requireProjectAccess } from '@/lib/authz/projects'
import { enqueueInboxReturn } from './inbox-return'
import * as repository from './repository'
import {
  archiveAll,
  archiveItem,
  markAllRead,
  markAnchorItemsReadFor,
  markMarksSetReadFor,
  markRead,
  markResourceItemsReadFor,
  markRevisionReadFor,
  markUnread,
  unarchiveAll,
  unarchiveItem,
  unsnoozeItem,
} from './service'
import { snoozeItem } from './inbox-snooze'
import { ALL_TYPES, featureGrants, row, session } from './service.fixtures'

beforeEach(() => {
  vi.stubEnv('REQUIRE_AUTH', 'true')
  featureGrants.collaboration = true
  laneScopes.length = 0
  vi.mocked(hasPlatformPermission).mockResolvedValue(false)
  vi.mocked(getPlatformOrganizationId).mockResolvedValue('org_platform')
  vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 3, unread: 0 })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('mutations are scoped to the caller\'s own inbox', () => {
  it('marks read with the caller\'s user + organization, so foreign ids match nothing', async () => {
    vi.mocked(repository.markInboxItemsRead).mockResolvedValue(0)

    const result = await markRead(session, ['item_of_another_user'])

    expect(repository.markInboxItemsRead).toHaveBeenCalledWith(
      'org_1',
      'user_1',
      ['item_of_another_user'],
      [...ALL_TYPES],
    )
    expect(result).toEqual({ affected: 0, pending: 3 })
  })

  it('marks everything read for the caller only', async () => {
    vi.mocked(repository.markAllInboxItemsRead).mockResolvedValue(5)
    vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 0, unread: 0 })

    expect(await markAllRead(session)).toEqual({ affected: 5, pending: 0 })
    expect(repository.markAllInboxItemsRead).toHaveBeenCalledWith('org_1', 'user_1', [
      ...ALL_TYPES,
    ])
    expect(publishToUser).toHaveBeenCalledWith('user_1', { kind: 'inbox.changed', pending: 0, unread: 0 })
  })

  it('empties the caller\'s inbox, open requests included, and undoes it by the time it answered', async () => {
    vi.mocked(repository.archiveAllInboxItems).mockResolvedValue(20)
    vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 0, unread: 0 })

    const result = await archiveAll(session)

    expect(result).toEqual({ affected: 20, pending: 0, archivedAt: expect.any(String) })
    const at = vi.mocked(repository.archiveAllInboxItems).mock.calls[0]?.[3]
    expect(repository.archiveAllInboxItems).toHaveBeenCalledWith('org_1', 'user_1', [...ALL_TYPES], at, {})
    expect(at?.toISOString()).toBe(result.archivedAt)
    expect(publishToUser).toHaveBeenCalledWith('user_1', { kind: 'inbox.changed', pending: 0, unread: 0 })

    vi.mocked(repository.unarchiveInboxItemsArchivedAt).mockResolvedValue(20)
    vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 20, unread: 0 })
    expect(await unarchiveAll(session, result.archivedAt)).toEqual({ affected: 20, pending: 20 })
    expect(repository.unarchiveInboxItemsArchivedAt).toHaveBeenCalledWith('org_1', 'user_1', [...ALL_TYPES], at)
  })

  it('answers 404 for archiving an item that is not the caller\'s', async () => {
    vi.mocked(repository.archiveInboxItem).mockResolvedValue(false)

    await expect(archiveItem(session, 'item_of_another_user')).rejects.toBeInstanceOf(NotFoundError)

    expect(repository.archiveInboxItem).toHaveBeenCalledWith(
      'org_1',
      'user_1',
      'item_of_another_user',
      [...ALL_TYPES],
      undefined,
    )
    expect(repository.archiveInboxItem).toHaveBeenCalledTimes(1)
    expect(publishToUser).not.toHaveBeenCalled()
  })

  it.each([
    ['refuses to put away what only an answer settles', true],
    ['lets go of it once the person left the project it is about', false],
  ])('%s', async (_what, stillThere) => {
    vi.mocked(repository.findInboxItemForRecipient).mockResolvedValue(row({ id: 'asked', type: 'decision.confirm_requested', resourceType: 'project', resourceId: 'p1' }))
    vi.mocked(repository.archiveInboxItem).mockImplementation(async (_org, _user, _id, _types, options) => options?.outOfReach === true)
    if (stillThere) vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-viewer' } as never)
    else vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())
    const put = archiveItem(session, 'asked')
    if (stillThere) await expect(put).rejects.toBeInstanceOf(NotFoundError)
    else expect((await put).affected).toBe(1)
  })

  it('narrows both mutations to the types the caller may see', async () => {
    featureGrants.collaboration = false
    vi.mocked(repository.markInboxItemsRead).mockResolvedValue(0)
    vi.mocked(repository.archiveInboxItem).mockResolvedValue(false)

    await markRead(session, ['collab_item'])
    const readScope = vi.mocked(repository.markInboxItemsRead).mock.calls[0]![3]
    expect(readScope).not.toContain('mention.requested')
    expect(readScope).toContain('storage.quota_warning')

    await expect(archiveItem(session, 'collab_item')).rejects.toBeInstanceOf(NotFoundError)
    const archiveScope = vi.mocked(repository.archiveInboxItem).mock.calls[0]![3]
    expect(archiveScope).toEqual(readScope)
  })

  it('clears a resource\'s items for the caller when they open it (IB-9)', async () => {
    vi.mocked(repository.markResourceItemsRead).mockResolvedValue(4)
    vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 1, unread: 0 })

    const result = await markResourceItemsReadFor(session, 'conversation', 'conv_1')

    expect(repository.markResourceItemsRead).toHaveBeenCalledWith(
      'org_1',
      'user_1',
      'conversation',
      'conv_1',
    )
    expect(result).toEqual({ affected: 4, pending: 1 })
  })
})

describe('the reader’s own read state and archive', () => {
  it('marks items unread for the caller only, in the types they may see, and refreshes the badge', async () => {
    vi.mocked(repository.markInboxItemsUnread).mockResolvedValue(1)
    vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 4, unread: 0 })

    expect(await markUnread(session, ['item_1'])).toEqual({ affected: 1, pending: 4 })
    expect(repository.markInboxItemsUnread).toHaveBeenCalledWith('org_1', 'user_1', ['item_1'], [...ALL_TYPES])
    expect(publishToUser).toHaveBeenCalledWith('user_1', { kind: 'inbox.changed', pending: 4, unread: 0 })
  })

  it('restores an archived item, and answers 404 for one that is not the caller’s', async () => {
    vi.mocked(repository.unarchiveInboxItem).mockResolvedValueOnce(true)
    expect(await unarchiveItem(session, 'item_1')).toEqual({ affected: 1, pending: 3 })
    expect(repository.unarchiveInboxItem).toHaveBeenCalledWith('org_1', 'user_1', 'item_1', [...ALL_TYPES])

    vi.mocked(repository.unarchiveInboxItem).mockResolvedValueOnce(false)
    await expect(unarchiveItem(session, 'item_of_another_user')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('reads the news about one mark when the caller opens it, in the types they may see', async () => {
    vi.mocked(repository.markAnchorItemsRead).mockResolvedValue(2)
    vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 1, unread: 0 })

    expect(await markAnchorItemsReadFor(session, 'document', 'doc_1', 'mark_4')).toEqual({ affected: 2, pending: 1 })
    expect(repository.markAnchorItemsRead).toHaveBeenCalledWith('org_1', 'user_1', 'document', 'doc_1', 'mark_4', [
      ...ALL_TYPES,
    ])
    expect(publishToUser).toHaveBeenCalledWith('user_1', { kind: 'inbox.changed', pending: 1, unread: 0 })
  })

  it('reads the rows about new marks when the caller opens the document’s review, and only those', async () => {
    vi.mocked(repository.markResourceItemsRead).mockResolvedValue(1)
    vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 0, unread: 0 })

    expect(await markMarksSetReadFor(session, 'document', 'doc_1')).toEqual({ affected: 1, pending: 0 })
    expect(repository.markResourceItemsRead).toHaveBeenCalledWith('org_1', 'user_1', 'document', 'doc_1', {
      groupAnchor: 'set:',
      types: [...ALL_TYPES],
    })
    expect(publishToUser).toHaveBeenCalledWith('user_1', { kind: 'inbox.changed', pending: 0, unread: 0 })
  })

  it('reads the rows telling of a new Fassung when the caller opens that document, and none on its Anmerkungen', async () => {
    vi.mocked(repository.markResourceItemsRead).mockResolvedValue(2)
    vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 0, unread: 0 })

    expect(await markRevisionReadFor(session, 'doc_1')).toEqual({ affected: 2, pending: 0 })
    expect(repository.markResourceItemsRead).toHaveBeenCalledWith('org_1', 'user_1', 'document', 'doc_1', {
      types: ['document.new_revision', 'document.fire_rating_changed'],
    })
    expect(publishToUser).toHaveBeenCalledWith('user_1', { kind: 'inbox.changed', pending: 0, unread: 0 })
  })

  it('nudges nobody when the mark had no news: every open inbox would re-read for nothing', async () => {
    vi.mocked(repository.markAnchorItemsRead).mockResolvedValue(0)
    vi.mocked(repository.countInboxBadge).mockResolvedValue({ pending: 4, unread: 0 })

    expect(await markAnchorItemsReadFor(session, 'document', 'doc_1', 'mark_4')).toEqual({ affected: 0, pending: 4 })
    expect(publishToUser).not.toHaveBeenCalled()
  })
})

describe('postponing an item', () => {
  const until = new Date(Date.now() + 3 * 3_600_000).toISOString()

  it('puts it off for the caller only, and arranges its return', async () => {
    vi.mocked(repository.snoozeInboxItem).mockResolvedValue(true)
    expect(await snoozeItem(session, 'item_1', until)).toEqual({ affected: 1, pending: 3 })
    expect(repository.snoozeInboxItem).toHaveBeenCalledWith('org_1', 'user_1', 'item_1', new Date(until), [...ALL_TYPES])
    expect(enqueueInboxReturn).toHaveBeenCalledExactlyOnceWith({ organizationId: 'org_1', recipientUserId: 'user_1', itemId: 'item_1', until: new Date(until) })
  })

  it('answers 404 for one that is not the caller’s or is over, and arranges nothing', async () => {
    vi.mocked(repository.snoozeInboxItem).mockResolvedValue(false)
    await expect(snoozeItem(session, 'item_x', until)).rejects.toBeInstanceOf(NotFoundError)
    expect(enqueueInboxReturn).not.toHaveBeenCalled()
  })

  it('brings one back before its time', async () => {
    vi.mocked(repository.unsnoozeInboxItem).mockResolvedValue(true)
    expect((await unsnoozeItem(session, 'item_1')).affected).toBe(1)
    expect(repository.unsnoozeInboxItem).toHaveBeenCalledWith('org_1', 'user_1', 'item_1', [...ALL_TYPES])
  })
})

it('finishes the news alone, up to the newest the person saw', async () => {
  vi.mocked(repository.archiveAllInboxItems).mockResolvedValue(4)
  await archiveAll(session, { newsUpTo: '2026-12-22T08:00:00.123Z' })
  expect(repository.archiveAllInboxItems).toHaveBeenLastCalledWith('org_1', 'user_1', [...ALL_TYPES], expect.any(Date), { newsUpTo: new Date('2026-12-22T08:00:00.123Z') })
})
