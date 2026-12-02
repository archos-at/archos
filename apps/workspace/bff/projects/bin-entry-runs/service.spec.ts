/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { BinEntryRun } from '@/lib/db/schema/bin-entry-runs'

const access = { levelOf: () => 'write', mayRestore: vi.fn(), restoreBlocked: 'no_write', mayPurge: vi.fn() }
const policy = { access: vi.fn(async () => access), assertMayPurge: vi.fn() }

vi.mock('server-only', () => ({}))
vi.mock('./repository', () => ({
  insertBinEntryRun: vi.fn(),
  findBinEntryRun: vi.fn(),
  updateBinEntryRun: vi.fn(),
  failStalledBinEntryRun: vi.fn(),
}))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn().mockResolvedValue({ jobId: 'job' }) }))
vi.mock('@/lib/projects/bin-shelf', () => ({ binPolicyOf: vi.fn(() => policy) }))
vi.mock('@/lib/projects/folder-bin', () => ({ listPurgeableBinEntries: vi.fn(), listReadableBinEntries: vi.fn() }))

import { ForbiddenError } from '@/lib/api/errors'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { binPolicyOf } from '@/lib/projects/bin-shelf'
import { listPurgeableBinEntries, listReadableBinEntries } from '@/lib/projects/folder-bin'
import { failStalledBinEntryRun, findBinEntryRun, insertBinEntryRun, updateBinEntryRun } from './repository'
import { binEntryRunView, getBinEntryRun, startBinEntryRun } from './service'

const session = {
  userId: 'user_1',
  email: 'lena@example.test',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  name: null,
  accessToken: '',
  featureFlags: null,
} satisfies AuthorizedSession

const PROJECT = '3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7'
const A = '0b9a8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d'
const B = '1c0b9a8d-7e6f-4b5a-9c3d-2e1f0a9b8c7d'
const GONE = '2d1c0b9a-8e7f-4c6b-ad4e-3f2a1b0c9d8e'

function runRow(patch: Partial<BinEntryRun> = {}): BinEntryRun {
  return {
    id: 'run_1',
    organizationId: 'org_1',
    scope: 'project',
    projectId: PROJECT,
    requestedBy: 'user_1',
    kind: 'restore',
    status: 'running',
    entryIds: [A, B],
    cursor: 0,
    doneIds: [],
    refusals: [],
    jobId: 'job_1',
    createdAt: new Date(),
    updatedAt: new Date(),
    finishedAt: null,
    ...patch,
  }
}

const root = (folderId: string) => ({ folderId, status: 'pending', documentId: null })

beforeEach(() => {
  vi.clearAllMocks()
  access.mayRestore.mockResolvedValue(true)
  vi.mocked(insertBinEntryRun).mockImplementation(async (run) => runRow({ ...run, jobId: run.jobId ?? null } as Partial<BinEntryRun>))
})

describe('startBinEntryRun', () => {
  it('restores only the entries still in the bin that the reader may read, and lists the rest as gone', async () => {
    vi.mocked(listReadableBinEntries).mockResolvedValue([root(A), root(B)])
    const view = await startBinEntryRun(session, { scope: 'project', projectId: PROJECT, kind: 'restore', folderIds: [A, GONE, A] })
    expect(binPolicyOf).toHaveBeenCalledWith({ kind: 'project', projectId: PROJECT })
    expect(listReadableBinEntries).toHaveBeenCalledWith('org_1', { kind: 'project', projectId: PROJECT }, access, ['pending'])
    expect(insertBinEntryRun).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'restore', entryIds: [A], refusals: [{ folderId: GONE, reason: 'gone' }], requestedBy: 'user_1' })
    )
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'restore_bin_entries', organizationId: 'org_1' }))
    expect(view).toMatchObject({ kind: 'restore', total: 2, done: 1 })
  })

  it('refuses a restore to someone who may not restore from this bin, before anything is recorded', async () => {
    access.mayRestore.mockResolvedValue(false)
    await expect(startBinEntryRun(session, { scope: 'office_shelf', kind: 'restore', folderIds: [A] })).rejects.toBeInstanceOf(ForbiddenError)
    expect(insertBinEntryRun).not.toHaveBeenCalled()
  })

  it('empties the caller’s own bin: every entry it may purge, behind the shelf’s purge check', async () => {
    vi.mocked(listPurgeableBinEntries).mockResolvedValue([root(A), root(B)])
    await startBinEntryRun(session, { scope: 'personal', kind: 'purge' })
    expect(binPolicyOf).toHaveBeenCalledWith({ kind: 'personal', userId: 'user_1' })
    expect(policy.assertMayPurge).toHaveBeenCalledWith(session)
    expect(insertBinEntryRun).toHaveBeenCalledWith(expect.objectContaining({ scope: 'personal', projectId: null, kind: 'purge', entryIds: [A, B] }))
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'purge_bin_entries' }))
  })

  it('refuses to empty for someone the shelf does not let purge, and says when nothing is left to purge', async () => {
    policy.assertMayPurge.mockRejectedValueOnce(new ForbiddenError())
    await expect(startBinEntryRun(session, { scope: 'project', projectId: PROJECT, kind: 'purge' })).rejects.toMatchObject({ status: 403 })
    vi.mocked(listPurgeableBinEntries).mockResolvedValue([])
    await expect(startBinEntryRun(session, { scope: 'project', projectId: PROJECT, kind: 'purge' })).rejects.toMatchObject({
      status: 409,
      details: { reason: 'bin-empty' },
    })
    expect(insertBinEntryRun).not.toHaveBeenCalled()
  })

  it('marks the run failed when its job cannot be queued', async () => {
    vi.mocked(listReadableBinEntries).mockResolvedValue([root(A)])
    vi.mocked(enqueueJob).mockRejectedValueOnce(new Error('queue down'))
    await expect(startBinEntryRun(session, { scope: 'office_shelf', kind: 'restore', folderIds: [A] })).rejects.toThrow('queue down')
    expect(updateBinEntryRun).toHaveBeenCalledWith('org_1', 'run_1', ['running'], expect.objectContaining({ status: 'failed' }))
  })
})

describe('getBinEntryRun', () => {
  it('answers the requester only', async () => {
    vi.mocked(findBinEntryRun).mockResolvedValue(runRow({ requestedBy: 'someone_else' }))
    await expect(getBinEntryRun(session, 'run_1')).rejects.toMatchObject({ status: 404 })
  })

  it('ends a working run whose job is gone', async () => {
    vi.mocked(findBinEntryRun).mockResolvedValue(runRow())
    vi.mocked(failStalledBinEntryRun).mockResolvedValue(runRow({ status: 'failed' }))
    expect((await getBinEntryRun(session, 'run_1')).status).toBe('failed')
  })

  it('counts refusals of entries never listed as done', () => {
    const view = binEntryRunView(runRow({ entryIds: [A], cursor: 1, doneIds: [A], refusals: [{ folderId: GONE, reason: 'gone' }] }))
    expect(view).toMatchObject({ total: 2, done: 2, completed: [A], refused: [{ folderId: GONE, reason: 'gone' }] })
  })
})
