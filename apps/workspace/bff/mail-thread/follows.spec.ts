/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./follow-repository', () => ({
  endFollow: vi.fn(),
  extendRunningFollows: vi.fn(async () => []),
  findRunningFollow: vi.fn(),
  renewFollow: vi.fn(),
  startFollow: vi.fn(),
}))
vi.mock('./repository', () => ({ findVisibleThread: vi.fn() }))
vi.mock('./write-repository', () => ({ findWritableThread: vi.fn() }))
vi.mock('@/lib/inbound-mail/access', () => ({
  managesProject: vi.fn(async () => false),
  requireInboundMailEnabled: vi.fn(),
  requireMailReviewer: vi.fn(async () => ({ closed: false })),
}))
vi.mock('@/lib/authz/folder-access', () => ({
  getHiddenFolderIds: vi.fn(async () => []),
  requireFolderWrite: vi.fn(async () => undefined),
}))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({ closed: false })) }))
vi.mock('@/lib/audit/after-commit', () => ({ recordAuditEventAfterCommit: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/realtime/door-events', () => ({ publishProjectChanged: vi.fn() }))
vi.mock('@/lib/inbound-mail/announce', () => ({
  announceFollowEnded: vi.fn(async () => true),
  announceFollowsEnded: vi.fn(async () => undefined),
  settleFollowExpiring: vi.fn(async () => undefined),
}))
vi.mock('@/lib/inbound-mail/repository', () => ({ endProjectFollows: vi.fn(async () => []) }))
vi.mock('@/lib/db', () => ({ getDb: vi.fn(() => 'db') }))

import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { captureServer } from '@/lib/analytics/posthog-server'
import { recordAuditEventAfterCommit } from '@/lib/audit/after-commit'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireFolderWrite } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import type { MailThreadFollowRow } from '@/lib/db/schema/mail-thread'
import { managesProject, requireInboundMailEnabled, requireMailReviewer } from '@/lib/inbound-mail/access'
import { announceFollowEnded, announceFollowsEnded, settleFollowExpiring } from '@/lib/inbound-mail/announce'
import { endProjectFollows } from '@/lib/inbound-mail/repository'
import { publishProjectChanged } from '@/lib/realtime/door-events'
import { endFollow, extendRunningFollows, findRunningFollow, renewFollow, startFollow } from './follow-repository'
import {
  endFollowBySystem,
  endFollowsOnProjectClose,
  extendFollowsOnFiling,
  followByDefault,
  followMailThread,
  unfollowMailThread,
} from './follows'
import type { ThreadRow } from './repository'
import { findVisibleThread } from './repository'
import { findWritableThread, type WritableThread } from './write-repository'

const PROJECT = '3f0b1c2d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
const THREAD = '4e5f6a7b-8c9d-4e0f-8a1b-2c3d4e5f6a7b'
const ME = 'user_01JCX0R4D8M2W6YB3N5Q7T9V1A'
const COLLEAGUE = 'user_01JCX0R4D8M2W6YB3N5Q7T9V2B'
const DAY = 24 * 60 * 60 * 1000
const session = { userId: ME, organizationId: 'org_1', email: 'petra@example.test' } as AuthorizedSession

function followRow(overrides: Partial<MailThreadFollowRow> = {}): MailThreadFollowRow {
  const createdAt = new Date(Date.now() - 10 * DAY)
  return {
    id: 'f-1',
    organizationId: 'org_1',
    projectId: PROJECT,
    threadId: THREAD,
    userId: ME,
    createdAt,
    expiresAt: new Date(Date.now() + 50 * DAY),
    renewedAt: null,
    dailyCap: 20,
    expiringNotifiedAt: null,
    endedAt: null,
    endedBy: null,
    endedReason: null,
    ...overrides,
  }
}

const thread: WritableThread = {
  thread: { id: THREAD } as WritableThread['thread'],
  document: { id: 'doc-1', filename: 'Statik.md', folderId: 'folder-statik', contentHash: 'h' },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(findVisibleThread).mockResolvedValue({ id: THREAD } as ThreadRow)
  vi.mocked(findWritableThread).mockResolvedValue(thread)
  vi.mocked(findRunningFollow).mockResolvedValue(null)
  vi.mocked(startFollow).mockImplementation(async (row) => followRow({ ...row, createdAt: row.createdAt as Date, expiresAt: row.expiresAt as Date }))
  vi.mocked(renewFollow).mockImplementation(async (id, until, now) => followRow({ id, expiresAt: until, renewedAt: now }))
  vi.mocked(endFollow).mockImplementation(async (id, end, now) =>
    followRow({ id, endedAt: now ?? new Date(), endedBy: end.endedBy, endedReason: end.reason }),
  )
  vi.mocked(managesProject).mockResolvedValue(false)
  vi.mocked(requireMailReviewer).mockResolvedValue({ closed: false })
  vi.mocked(requireFolderWrite).mockResolvedValue(undefined)
})

describe('followByDefault: a person who files a text into a Verlauf follows it', () => {
  it('starts a follow of 60 days as the filer, audited and counted as one started by default', async () => {
    const before = Date.now()
    expect(await followByDefault(session, PROJECT, THREAD)).toBe('started')
    const row = vi.mocked(startFollow).mock.calls[0]![0]
    expect(row).toMatchObject({ organizationId: 'org_1', projectId: PROJECT, threadId: THREAD, userId: ME })
    const days = ((row.expiresAt as Date).getTime() - before) / DAY
    expect(days).toBeGreaterThan(59.99)
    expect(days).toBeLessThan(60.01)
    expect(requireFolderWrite).toHaveBeenCalledWith(session, PROJECT, ['folder-statik'])
    expect(recordAuditEventAfterCommit).toHaveBeenCalledWith(expect.objectContaining({ action: 'mail_thread.follow_started' }))
    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'mail_thread_followed', properties: { action: 'start', days: 60, by_default: true } }),
    )
    expect(publishProjectChanged).toHaveBeenCalledWith('org_1', PROJECT)
  })

  it('leaves a running follow as it is: no second follow, no renewal', async () => {
    vi.mocked(findRunningFollow).mockResolvedValue(followRow())
    expect(await followByDefault(session, PROJECT, THREAD)).toBe('running')
    expect(startFollow).not.toHaveBeenCalled()
    expect(renewFollow).not.toHaveBeenCalled()
  })

  it('ends a follow that ran out but was not swept yet, then starts a new one', async () => {
    vi.mocked(findRunningFollow).mockResolvedValue(followRow({ id: 'f-old', expiresAt: new Date(Date.now() - 1) }))
    expect(await followByDefault(session, PROJECT, THREAD)).toBe('started')
    expect(endFollow).toHaveBeenCalledWith('f-old', { reason: 'expired', endedBy: null }, expect.any(Date))
    expect(startFollow).toHaveBeenCalledOnce()
  })

  it('leaves a follow that ran out to the sweep when the filer may no longer follow', async () => {
    vi.mocked(findRunningFollow).mockResolvedValue(followRow({ id: 'f-old', expiresAt: new Date(Date.now() - 1) }))
    vi.mocked(findWritableThread).mockResolvedValue(null)
    expect(await followByDefault(session, PROJECT, THREAD)).toBe('refused')
    expect(endFollow).not.toHaveBeenCalled()
  })

  it('takes a concurrent start as running (the one running follow per person and Verlauf)', async () => {
    vi.mocked(startFollow).mockResolvedValue(null)
    expect(await followByDefault(session, PROJECT, THREAD)).toBe('running')
    expect(recordAuditEventAfterCommit).not.toHaveBeenCalled()
  })

  it.each([
    ['may not write the Verlauf’s folder', () => vi.mocked(requireFolderWrite).mockRejectedValue(new ForbiddenError('no'))],
    ['lost the project', () => vi.mocked(requireMailReviewer).mockRejectedValue(new NotFoundError())],
    ['works in a closed project', () => vi.mocked(requireMailReviewer).mockResolvedValue({ closed: true })],
    ['cannot see the Verlauf’s document', () => vi.mocked(findWritableThread).mockResolvedValue(null)],
  ])('starts nothing for a filer who %s, and does not throw', async (_name, arrange) => {
    arrange()
    expect(await followByDefault(session, PROJECT, THREAD)).toBe('refused')
    expect(startFollow).not.toHaveBeenCalled()
  })

  it('lets a fault it cannot read as a refusal through, for the caller to log', async () => {
    vi.mocked(requireFolderWrite).mockRejectedValue(new Error('FGA timed out'))
    await expect(followByDefault(session, PROJECT, THREAD)).rejects.toThrow('FGA timed out')
    expect(startFollow).not.toHaveBeenCalled()
  })
})

describe('followMailThread', () => {
  it('starts a follow of 60 days as the caller, audited and counted', async () => {
    const before = Date.now()
    const result = await followMailThread(session, PROJECT, THREAD, {})
    expect(result.renewed).toBe(false)
    const row = vi.mocked(startFollow).mock.calls[0]![0]
    expect(row).toMatchObject({ organizationId: 'org_1', projectId: PROJECT, threadId: THREAD, userId: ME })
    const days = ((row.expiresAt as Date).getTime() - before) / DAY
    expect(days).toBeGreaterThan(59.99)
    expect(days).toBeLessThan(60.01)
    expect(recordAuditEventAfterCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'mail_thread.follow_started',
        actor: { userId: ME, email: 'petra@example.test' },
        targetId: THREAD,
        metadata: { projectId: PROJECT, followId: 'f-1', days: 60, renewed: false },
      }),
    )
    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'mail_thread_followed', distinctId: ME, properties: { action: 'start', days: 60, by_default: false } }),
    )
  })

  it('asks the rights an append is filed with: a reviewer of the mail, the thread readable, its folder writable', async () => {
    await followMailThread(session, PROJECT, THREAD, { days: 7 })
    expect(requireMailReviewer).toHaveBeenCalledWith(session, PROJECT)
    expect(requireFolderWrite).toHaveBeenCalledWith(session, PROJECT, ['folder-statik'])
  })

  it('is not found for a thread the caller may not read, or whose document is not live for them', async () => {
    vi.mocked(findVisibleThread).mockResolvedValueOnce(null)
    await expect(followMailThread(session, PROJECT, THREAD, {})).rejects.toBeInstanceOf(NotFoundError)
    vi.mocked(findWritableThread).mockResolvedValueOnce(null)
    await expect(followMailThread(session, PROJECT, THREAD, {})).rejects.toBeInstanceOf(NotFoundError)
    expect(startFollow).not.toHaveBeenCalled()
  })

  it('refuses a caller who may not write the thread document’s folder, or a closed project, and starts nothing', async () => {
    vi.mocked(requireFolderWrite).mockRejectedValueOnce(new ForbiddenError('closed', { reason: 'project-closed' }))
    await expect(followMailThread(session, PROJECT, THREAD, {})).rejects.toBeInstanceOf(ForbiddenError)
    expect(startFollow).not.toHaveBeenCalled()
    expect(recordAuditEventAfterCommit).not.toHaveBeenCalled()
  })

  it('renews the running follow rather than starting a second', async () => {
    vi.mocked(findRunningFollow).mockResolvedValue(followRow())
    const result = await followMailThread(session, PROJECT, THREAD, { days: 90 })
    expect(result.renewed).toBe(true)
    expect(startFollow).not.toHaveBeenCalled()
    expect(renewFollow).toHaveBeenCalledWith('f-1', expect.any(Date), expect.any(Date))
    expect(captureServer).toHaveBeenCalledWith(expect.objectContaining({ properties: { action: 'renew', days: 90, by_default: false } }))
    expect(settleFollowExpiring).toHaveBeenCalledWith('org_1', ['f-1'])
  })

  it('ends a follow that ran out but was not swept yet, then starts a new one', async () => {
    vi.mocked(findRunningFollow).mockResolvedValue(followRow({ id: 'f-old', expiresAt: new Date(Date.now() - 1) }))
    vi.mocked(startFollow).mockResolvedValue(followRow({ id: 'f-new' }))
    const result = await followMailThread(session, PROJECT, THREAD, {})
    expect(endFollow).toHaveBeenCalledWith('f-old', { reason: 'expired', endedBy: null }, expect.any(Date))
    expect(result).toMatchObject({ renewed: false, follow: { id: 'f-new' } })
    expect(settleFollowExpiring).toHaveBeenCalledWith('org_1', ['f-old'])
  })

  it('renews the follow another request started between its read and its insert', async () => {
    vi.mocked(startFollow).mockResolvedValueOnce(null)
    vi.mocked(findRunningFollow).mockResolvedValueOnce(null).mockResolvedValueOnce(followRow({ id: 'f-race' }))
    const result = await followMailThread(session, PROJECT, THREAD, {})
    expect(result).toMatchObject({ renewed: true, follow: { id: 'f-race' } })
  })
})

describe('unfollowMailThread', () => {
  it('ends the caller’s own follow as `unfollowed`, by them', async () => {
    vi.mocked(findRunningFollow).mockResolvedValue(followRow())
    expect(await unfollowMailThread(session, PROJECT, THREAD, {})).toEqual({ endedFollowId: 'f-1' })
    expect(requireInboundMailEnabled).toHaveBeenCalledWith(session)
    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:view')
    expect(endFollow).toHaveBeenCalledWith('f-1', { reason: 'unfollowed', endedBy: ME })
    expect(recordAuditEventAfterCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'mail_thread.follow_ended',
        actor: { userId: ME, email: 'petra@example.test' },
        metadata: { projectId: PROJECT, followId: 'f-1', reason: 'unfollowed', followerUserId: ME },
        idempotencyKey: 'mail_thread.follow_ended:f-1',
      }),
    )
    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'mail_thread_followed', distinctId: ME, properties: { action: 'end', reason: 'unfollowed' } }),
    )
    expect(settleFollowExpiring).toHaveBeenCalledWith('org_1', ['f-1'])
  })

  it('refuses ending someone else’s follow without project:manage', async () => {
    vi.mocked(findRunningFollow).mockResolvedValue(followRow({ userId: COLLEAGUE }))
    await expect(unfollowMailThread(session, PROJECT, THREAD, { userId: COLLEAGUE })).rejects.toBeInstanceOf(ForbiddenError)
    expect(endFollow).not.toHaveBeenCalled()
  })

  it('lets a project manager end someone else’s follow, recorded as revoked by them', async () => {
    vi.mocked(managesProject).mockResolvedValue(true)
    vi.mocked(findRunningFollow).mockResolvedValue(followRow({ userId: COLLEAGUE }))
    vi.mocked(endFollow).mockResolvedValueOnce(
      followRow({ userId: COLLEAGUE, endedAt: new Date(), endedBy: ME, endedReason: 'revoked_by_manager' }),
    )
    expect(await unfollowMailThread(session, PROJECT, THREAD, { userId: COLLEAGUE })).toEqual({ endedFollowId: 'f-1' })
    expect(findRunningFollow).toHaveBeenCalledWith(THREAD, COLLEAGUE)
    expect(endFollow).toHaveBeenCalledWith('f-1', { reason: 'revoked_by_manager', endedBy: ME })
    expect(settleFollowExpiring).toHaveBeenCalledWith('org_1', ['f-1'])
    expect(announceFollowEnded).toHaveBeenCalledWith({
      organizationId: 'org_1',
      projectId: PROJECT,
      followId: 'f-1',
      followerUserId: COLLEAGUE,
      reason: 'revoked_by_manager',
      endedBy: ME,
    })
  })

  it('changes nothing when no follow runs, and is not found for a thread the caller may not read', async () => {
    expect(await unfollowMailThread(session, PROJECT, THREAD, {})).toEqual({ endedFollowId: null })
    vi.mocked(findVisibleThread).mockResolvedValue(null)
    await expect(unfollowMailThread(session, PROJECT, THREAD, {})).rejects.toBeInstanceOf(NotFoundError)
    expect(endFollow).not.toHaveBeenCalled()
  })

  it('never ends a follow of another project named through this one', async () => {
    vi.mocked(findRunningFollow).mockResolvedValue(followRow({ projectId: 'another-project' }))
    expect(await unfollowMailThread(session, PROJECT, THREAD, {})).toEqual({ endedFollowId: null })
    expect(endFollow).not.toHaveBeenCalled()
  })

  it('records nothing when the follow ended in between', async () => {
    vi.mocked(findRunningFollow).mockResolvedValue(followRow())
    vi.mocked(endFollow).mockResolvedValue(null)
    expect(await unfollowMailThread(session, PROJECT, THREAD, {})).toEqual({ endedFollowId: null })
    expect(recordAuditEventAfterCommit).not.toHaveBeenCalled()
  })
})

describe('endFollowBySystem', () => {
  it('ends with the reason, by nobody, as the inbound mail system, and personless in PostHog', async () => {
    expect(await endFollowBySystem({ id: 'f-1' }, 'access_lost')).toBe(true)
    expect(endFollow).toHaveBeenCalledWith('f-1', { reason: 'access_lost', endedBy: null }, expect.any(Date))
    expect(recordAuditEventAfterCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: { userId: 'system:inbound_mail', email: null },
        metadata: expect.objectContaining({ reason: 'access_lost', followerUserId: ME }),
      }),
    )
    expect(captureServer).toHaveBeenCalledWith(
      expect.objectContaining({ distinctId: null, properties: { action: 'end', reason: 'access_lost' } }),
    )
    expect(settleFollowExpiring).toHaveBeenCalledWith('org_1', ['f-1'])
    expect(announceFollowEnded).toHaveBeenCalledWith({
      organizationId: 'org_1',
      projectId: PROJECT,
      followId: 'f-1',
      followerUserId: ME,
      reason: 'access_lost',
      endedBy: null,
    })
  })

  it('records once: a follow already ended is left as it is', async () => {
    vi.mocked(endFollow).mockResolvedValue(null)
    expect(await endFollowBySystem({ id: 'f-1' }, 'document_gone')).toBe(false)
    expect(recordAuditEventAfterCommit).not.toHaveBeenCalled()
    expect(settleFollowExpiring).not.toHaveBeenCalled()
    expect(announceFollowEnded).not.toHaveBeenCalled()
  })
})

describe('endFollowsOnProjectClose', () => {
  it('ends every running follow of the project as the person who closed it, each audited, counted and its renewal settled', async () => {
    const at = new Date('2026-10-27T09:00:00Z')
    vi.mocked(endProjectFollows).mockResolvedValueOnce([
      { id: 'f-1', threadId: THREAD, userId: ME },
      { id: 'f-2', threadId: THREAD, userId: COLLEAGUE },
    ])
    expect(await endFollowsOnProjectClose(session, PROJECT, at)).toBe(2)
    expect(endProjectFollows).toHaveBeenCalledWith('db', PROJECT, { endedBy: ME, reason: 'project_closed' }, at)
    const lines = vi.mocked(recordAuditEventAfterCommit).mock.calls.map(([event]) => event)
    expect(lines).toHaveLength(2)
    for (const line of lines) {
      expect(line).toMatchObject({ action: 'mail_thread.follow_ended', actor: { userId: ME }, metadata: { projectId: PROJECT, reason: 'project_closed' } })
    }
    expect(lines.map((line) => line.metadata?.followerUserId)).toEqual([ME, COLLEAGUE])
    expect(vi.mocked(captureServer).mock.calls.map(([event]) => event.properties)).toEqual([
      { action: 'end', reason: 'project_closed' },
      { action: 'end', reason: 'project_closed' },
    ])
    expect(settleFollowExpiring).toHaveBeenCalledWith('org_1', ['f-1', 'f-2'])
    expect(announceFollowsEnded).toHaveBeenCalledWith(
      'org_1',
      PROJECT,
      [
        { id: 'f-1', threadId: THREAD, userId: ME },
        { id: 'f-2', threadId: THREAD, userId: COLLEAGUE },
      ],
      'project_closed',
      ME,
    )
    expect(publishProjectChanged).toHaveBeenCalledWith('org_1', PROJECT)
  })

  it('does nothing more where nobody follows', async () => {
    expect(await endFollowsOnProjectClose(session, PROJECT)).toBe(0)
    expect(recordAuditEventAfterCommit).not.toHaveBeenCalled()
    expect(settleFollowExpiring).not.toHaveBeenCalled()
  })
})

describe('extendFollowsOnFiling: a follow runs while the conversation is active', () => {
  it('asks the Verlauf’s running follows to run 60 days from the filing, and settles their renewal notices so the sweep may ask again', async () => {
    const filedAt = new Date('2026-11-19T10:00:00Z')
    vi.mocked(extendRunningFollows).mockResolvedValueOnce([followRow({ id: 'f-1' }), followRow({ id: 'f-2', userId: COLLEAGUE })])
    expect(await extendFollowsOnFiling('org_1', THREAD, filedAt)).toBe(2)
    expect(extendRunningFollows).toHaveBeenCalledExactlyOnceWith(THREAD, new Date(filedAt.getTime() + 60 * DAY), filedAt)
    expect(settleFollowExpiring).toHaveBeenCalledExactlyOnceWith('org_1', ['f-1', 'f-2'])
  })

  it('starts nothing and settles nothing where no follow runs: one switched off stays off', async () => {
    expect(await extendFollowsOnFiling('org_1', THREAD)).toBe(0)
    expect(startFollow).not.toHaveBeenCalled()
    expect(renewFollow).not.toHaveBeenCalled()
    expect(settleFollowExpiring).not.toHaveBeenCalled()
  })
})
