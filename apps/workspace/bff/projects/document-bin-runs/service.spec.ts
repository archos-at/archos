/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentBinRun } from '@/lib/db/schema/document-bin-runs'

const assertMayDelete = vi.fn()

vi.mock('./repository', () => ({
  findBinCandidates: vi.fn(),
  findFolderCandidates: vi.fn(),
  insertDocumentBinRun: vi.fn(),
  findDocumentBinRun: vi.fn(),
  updateDocumentBinRun: vi.fn(),
  failStalledDocumentBinRun: vi.fn(),
}))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn().mockResolvedValue({ jobId: 'job' }) }))
vi.mock('@/lib/projects/bin-shelf', () => ({ binPolicyOf: vi.fn(() => ({ assertMayDelete })) }))

import { ForbiddenError } from '@/lib/api/errors'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { binPolicyOf } from '@/lib/projects/bin-shelf'
import {
  failStalledDocumentBinRun,
  findBinCandidates,
  findDocumentBinRun,
  findFolderCandidates,
  insertDocumentBinRun,
  updateDocumentBinRun,
} from './repository'
import { getDocumentBinRun, restoreDocumentBinRun, startDocumentBinRun } from './service'

const session = {
  userId: 'user_1',
  email: 'lena@example.test',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: ['project:documents:write'],
  name: null,
  accessToken: '',
  featureFlags: null,
} satisfies AuthorizedSession

const PROJECT = '3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7'
const A = '0b9a8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d'
const B = '1c0b9a8d-7e6f-4b5a-9c3d-2e1f0a9b8c7d'
const HIDDEN = '2d1c0b9a-8e7f-4c6b-ad4e-3f2a1b0c9d8e'

function runRow(patch: Partial<DocumentBinRun> = {}): DocumentBinRun {
  return {
    id: 'run_1',
    organizationId: 'org_1',
    scope: 'project',
    projectId: PROJECT,
    requestedBy: 'user_1',
    status: 'binning',
    documentIds: [A, B],
    cursor: 0,
    binnedIds: [],
    refusals: [],
    restoredIds: [],
    restoreFailures: [],
    folderIds: [],
    binnedFolderIds: [],
    folderRefusals: [],
    restoredFolderIds: [],
    folderRestoreFailures: [],
    purgeAfter: null,
    jobId: 'job_1',
    createdAt: new Date(),
    updatedAt: new Date(),
    finishedAt: null,
    ...patch,
  }
}

const projectDoc = (id: string) => ({ id, scope: 'project', projectId: PROJECT, ownerUserId: null })

describe('startDocumentBinRun', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(findFolderCandidates).mockResolvedValue([])
    vi.mocked(insertDocumentBinRun).mockImplementation(async (run) => runRow({ ...run, jobId: run.jobId ?? null }))
  })

  it('takes the selected folders of the same shelf beside the files, and records a folder that is gone', async () => {
    const FOLDER = '4f3e2d1c-0b9a-4c8d-9e7f-6a5b4c3d2e1f'
    const GONE = '5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d'
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A)])
    vi.mocked(findFolderCandidates).mockResolvedValue([
      { id: FOLDER, scope: 'project', projectId: PROJECT, ownerUserId: null, parentId: null, path: 'Pläne' },
    ])
    const view = await startDocumentBinRun(session, { documentIds: [A], folderIds: [FOLDER, GONE] })
    expect(findFolderCandidates).toHaveBeenCalledWith('org_1', [FOLDER, GONE])
    expect(insertDocumentBinRun).toHaveBeenCalledWith(
      expect.objectContaining({ documentIds: [A], folderIds: [FOLDER], folderRefusals: [{ folderId: GONE, reason: 'gone' }] })
    )
    expect(view).toMatchObject({ total: 3, folders: { refused: [{ folderId: GONE, reason: 'gone' }] } })
  })

  it('refuses a folder of another shelf than the files', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A)])
    vi.mocked(findFolderCandidates).mockResolvedValue([
      { id: B, scope: 'office_shelf', projectId: null, ownerUserId: null, parentId: null, path: 'Normen' },
    ])
    await expect(startDocumentBinRun(session, { documentIds: [A], folderIds: [B] })).rejects.toMatchObject({ status: 400 })
  })

  it('checks the shelf permission, records the ids the reader does not see as gone, and enqueues bin_documents', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A), projectDoc(B)])
    const view = await startDocumentBinRun(session, { documentIds: [A, B, HIDDEN, A] })

    expect(findBinCandidates).toHaveBeenCalledWith('org_1', 'user_1', [A, B, HIDDEN])
    expect(binPolicyOf).toHaveBeenCalledWith({ kind: 'project', projectId: PROJECT })
    expect(assertMayDelete).toHaveBeenCalledWith(session)
    expect(insertDocumentBinRun).toHaveBeenCalledWith(
      expect.objectContaining({ scope: 'project', projectId: PROJECT, documentIds: [A, B], refusals: [{ documentId: HIDDEN, reason: 'gone' }] })
    )
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'bin_documents', organizationId: 'org_1' }))
    expect(view).toMatchObject({ status: 'binning', total: 3, done: 1 })
  })

  it('refuses files from two shelves', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A), { id: B, scope: 'office_shelf', projectId: null, ownerUserId: null }])
    await expect(startDocumentBinRun(session, { documentIds: [A, B] })).rejects.toMatchObject({ status: 400 })
    expect(insertDocumentBinRun).not.toHaveBeenCalled()
  })

  it('lets the shelf policy refuse before anything is recorded', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A)])
    assertMayDelete.mockRejectedValueOnce(new ForbiddenError())
    await expect(startDocumentBinRun(session, { documentIds: [A] })).rejects.toMatchObject({ status: 403 })
    expect(insertDocumentBinRun).not.toHaveBeenCalled()
  })

  it('bins on the requester’s own shelf too, through its policy, which checks the personal shelf door', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([{ id: A, scope: 'personal', projectId: null, ownerUserId: 'user_1' }])
    await startDocumentBinRun(session, { documentIds: [A] })
    expect(binPolicyOf).toHaveBeenCalledWith({ kind: 'personal', userId: 'user_1' })
    expect(assertMayDelete).toHaveBeenCalledWith(session)
    expect(insertDocumentBinRun).toHaveBeenCalledWith(expect.objectContaining({ scope: 'personal', projectId: null }))
  })

  it('marks the run failed when its job cannot be queued', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A)])
    vi.mocked(enqueueJob).mockRejectedValueOnce(new Error('queue down'))
    await expect(startDocumentBinRun(session, { documentIds: [A] })).rejects.toThrow('queue down')
    expect(updateDocumentBinRun).toHaveBeenCalledWith('org_1', 'run_1', ['binning'], expect.objectContaining({ status: 'failed' }))
  })
})

describe('getDocumentBinRun and restoreDocumentBinRun', () => {
  beforeEach(() => vi.clearAllMocks())

  it('answers only the requester', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ requestedBy: 'someone_else' }))
    await expect(getDocumentBinRun(session, 'run_1')).rejects.toMatchObject({ status: 404 })
  })

  it('ends a working run whose job is gone', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow())
    vi.mocked(failStalledDocumentBinRun).mockResolvedValue(runRow({ status: 'failed' }))
    expect((await getDocumentBinRun(session, 'run_1')).status).toBe('failed')
  })

  it('restores the binned files through restore_binned_documents', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ status: 'binned', binnedIds: [A] }))
    vi.mocked(updateDocumentBinRun).mockResolvedValue(runRow({ status: 'restoring', binnedIds: [A] }))
    const view = await restoreDocumentBinRun(session, 'run_1')
    expect(updateDocumentBinRun).toHaveBeenCalledWith('org_1', 'run_1', ['binned', 'failed'], expect.objectContaining({ status: 'restoring', cursor: 0 }))
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'restore_binned_documents' }))
    expect(view.status).toBe('restoring')
  })

  it('undoes a delete on the personal shelf too, which now went to its bin', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ scope: 'personal', projectId: null, status: 'binned', binnedIds: [A] }))
    vi.mocked(updateDocumentBinRun).mockResolvedValue(runRow({ scope: 'personal', projectId: null, status: 'restoring', binnedIds: [A] }))
    expect((await restoreDocumentBinRun(session, 'run_1')).status).toBe('restoring')
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'restore_binned_documents' }))
  })

  it('offers no restore for a run that binned nothing', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValueOnce(runRow({ status: 'binned', binnedIds: [] }))
    await expect(restoreDocumentBinRun(session, 'run_1')).rejects.toMatchObject({ status: 409 })
    expect(enqueueJob).not.toHaveBeenCalled()
  })
})
