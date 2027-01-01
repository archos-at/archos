/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runAsActingSession } from '@/lib/agent-api/acting-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentMoveRun } from '@/lib/db/schema/document-move-runs'

vi.mock('./repository', () => ({
  findBinCandidates: vi.fn(),
  findFolderCandidates: vi.fn(),
  insertDocumentMoveRun: vi.fn(),
  findDocumentMoveRun: vi.fn(),
  updateDocumentMoveRun: vi.fn(),
  failStalledDocumentMoveRun: vi.fn(),
}))
vi.mock('@/lib/projects/folder-service', () => ({ requirePersonForAccessChange: vi.fn() }))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn().mockResolvedValue({ jobId: 'job' }) }))
vi.mock('@/lib/documents/shelf-authz', () => ({ requireShelfWrite: vi.fn() }))
vi.mock('@/lib/documents/shelf-folders', () => ({ findShelfFolder: vi.fn() }))
vi.mock('@/lib/office-shelf/office-pages', () => ({ areOfficePages: vi.fn(async () => true) }))

import { ForbiddenError } from '@/lib/api/errors'
import { requireShelfWrite } from '@/lib/documents/shelf-authz'
import { findShelfFolder } from '@/lib/documents/shelf-folders'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { areOfficePages } from '@/lib/office-shelf/office-pages'
import { requirePersonForAccessChange } from '@/lib/projects/folder-service'
import {
  findDocumentMoveRun,
  findFolderCandidates,
  findBinCandidates,
  insertDocumentMoveRun,
  updateDocumentMoveRun,
  type BinCandidate,
} from './repository'
import { resolveDocumentMoveRun, returnDocumentMoveRun, startDocumentMoveRun } from './service'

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
const PLANS = '4f3e2d1c-0b9a-4c8d-9e7f-6a5b4c3d2e1f'
const SITE = '5a4b3c2d-1e0f-4a9b-8c7d-6e5f4a3b2c1d'

function runRow(patch: Partial<DocumentMoveRun> = {}): DocumentMoveRun {
  return {
    id: 'run_1',
    organizationId: 'org_1',
    scope: 'project',
    projectId: PROJECT,
    requestedBy: 'user_1',
    status: 'moving',
    targetFolderId: SITE,
    items: [],
    cursor: 0,
    moved: [],
    refusals: [],
    conflicts: [],
    skippedIds: [],
    returnCursor: 0,
    returned: [],
    returnFailures: [],
    jobId: 'job_1',
    createdAt: new Date(),
    updatedAt: new Date(),
    finishedAt: null,
    ...patch,
  }
}

const projectDoc = (id: string, folderId: string | null = null): BinCandidate => ({
  id,
  organizationId: 'org_1',
  scope: 'project',
  projectId: PROJECT,
  ownerUserId: null,
  folderId,
  filename: `${id}.md`,
  contentType: 'text/markdown',
  authoredBy: 'user',
})
const projectFolder = (id: string, path: string, parentId: string | null = null) => ({
  id,
  scope: 'project',
  projectId: PROJECT,
  ownerUserId: null,
  parentId,
  path,
})

describe('startDocumentMoveRun', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(findBinCandidates).mockResolvedValue([])
    vi.mocked(findFolderCandidates).mockResolvedValue([])
    vi.mocked(findShelfFolder).mockResolvedValue({ id: SITE, path: 'Baustelle' } as Awaited<ReturnType<typeof findShelfFolder>>)
    vi.mocked(insertDocumentMoveRun).mockImplementation(async (run) => runRow({ ...run, jobId: run.jobId ?? null }))
  })

  it('checks the shelf write, lists folders before files, records what the reader does not see as gone, and enqueues move_items', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A, PLANS), projectDoc(B, SITE)])
    vi.mocked(findFolderCandidates).mockResolvedValue([projectFolder(PLANS, 'Pläne')])
    const view = await startDocumentMoveRun(session, {
      folderId: SITE,
      items: [
        { kind: 'document', id: A },
        { kind: 'document', id: B },
        { kind: 'document', id: HIDDEN },
        { kind: 'folder', id: PLANS },
      ],
    })

    expect(findBinCandidates).toHaveBeenCalledWith('org_1', 'user_1', [A, B, HIDDEN])
    expect(requireShelfWrite).toHaveBeenCalledWith(session, { kind: 'project', projectId: PROJECT }, expect.any(Function))
    expect(insertDocumentMoveRun).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'project',
        projectId: PROJECT,
        targetFolderId: SITE,
        items: [
          { kind: 'folder', id: PLANS, from: null },
          { kind: 'document', id: A, from: PLANS },
        ],
        refusals: [{ kind: 'document', id: HIDDEN, reason: 'gone' }],
      })
    )
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'move_items', organizationId: 'org_1' }))
    expect(view).toMatchObject({ status: 'moving', total: 3, folderId: SITE })
  })

  it('starts nothing when an agent’s move, or its undo, waits for the person', async () => {
    vi.mocked(findFolderCandidates).mockResolvedValue([projectFolder(PLANS, 'Pläne')])
    vi.mocked(requirePersonForAccessChange).mockRejectedValueOnce(new ForbiddenError()).mockRejectedValueOnce(new ForbiddenError())
    await expect(startDocumentMoveRun(session, { folderId: SITE, items: [{ kind: 'folder', id: PLANS }] })).rejects.toBeInstanceOf(ForbiddenError)
    vi.mocked(findDocumentMoveRun).mockResolvedValueOnce(runRow({ status: 'moved', moved: [{ kind: 'folder', id: PLANS, from: null }] }))
    await expect(returnDocumentMoveRun(session, 'run_1')).rejects.toBeInstanceOf(ForbiddenError)
    expect(vi.mocked(requirePersonForAccessChange).mock.calls.map(([, , moves]) => moves)).toEqual([[{ folderId: PLANS, to: SITE }], [{ folderId: PLANS, to: null }]])
    expect(insertDocumentMoveRun).not.toHaveBeenCalled()
    expect(enqueueJob).not.toHaveBeenCalled()
  })

  it('refuses a folder into itself or its own subtree before anything moves', async () => {
    vi.mocked(findShelfFolder).mockResolvedValue({ id: SITE, path: 'Pläne/Baustelle' } as Awaited<ReturnType<typeof findShelfFolder>>)
    vi.mocked(findFolderCandidates).mockResolvedValue([projectFolder(PLANS, 'Pläne'), projectFolder(SITE, 'Pläne/Baustelle', PLANS)])
    await startDocumentMoveRun(session, {
      folderId: SITE,
      items: [
        { kind: 'folder', id: PLANS },
        { kind: 'folder', id: SITE },
      ],
    })
    expect(insertDocumentMoveRun).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [],
        refusals: [
          { kind: 'folder', id: PLANS, reason: 'into_itself' },
          { kind: 'folder', id: SITE, reason: 'into_itself' },
        ],
      })
    )
  })

  it('refuses items from two shelves, and a target that is not on the shelf', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A)])
    vi.mocked(findFolderCandidates).mockResolvedValue([{ ...projectFolder(PLANS, 'Normen'), scope: 'office_shelf', projectId: null }])
    await expect(
      startDocumentMoveRun(session, { folderId: SITE, items: [{ kind: 'document', id: A }, { kind: 'folder', id: PLANS }] })
    ).rejects.toMatchObject({ status: 400 })
    vi.mocked(findFolderCandidates).mockResolvedValue([])
    vi.mocked(findShelfFolder).mockResolvedValue(undefined as unknown as Awaited<ReturnType<typeof findShelfFolder>>)
    await expect(startDocumentMoveRun(session, { folderId: SITE, items: [{ kind: 'document', id: A }] })).rejects.toMatchObject({
      status: 404,
    })
    expect(insertDocumentMoveRun).not.toHaveBeenCalled()
  })

  it('is a move of pages only where every file is one and no folder goes along', async () => {
    const concernsPagesOnly = async (items: Parameters<typeof startDocumentMoveRun>[1]['items']) => {
      await startDocumentMoveRun(session, { folderId: SITE, items })
      return vi.mocked(requireShelfWrite).mock.lastCall?.[2]?.()
    }
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A)])
    expect(await concernsPagesOnly([{ kind: 'document', id: A }])).toBe(true)
    expect(areOfficePages).toHaveBeenCalledWith([projectDoc(A)])
    vi.mocked(areOfficePages).mockResolvedValueOnce(false)
    expect(await concernsPagesOnly([{ kind: 'document', id: A }])).toBe(false)
    vi.mocked(findFolderCandidates).mockResolvedValue([projectFolder(PLANS, 'Pläne')])
    expect(await concernsPagesOnly([{ kind: 'document', id: A }, { kind: 'folder', id: PLANS }])).toBe(false)
  })

  it('lets the shelf write check refuse before anything is recorded', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A)])
    vi.mocked(requireShelfWrite).mockRejectedValueOnce(new ForbiddenError())
    await expect(startDocumentMoveRun(session, { folderId: null, items: [{ kind: 'document', id: A }] })).rejects.toMatchObject({
      status: 403,
    })
    expect(insertDocumentMoveRun).not.toHaveBeenCalled()
  })

  it('marks the run failed when its job cannot be queued', async () => {
    vi.mocked(findBinCandidates).mockResolvedValue([projectDoc(A)])
    vi.mocked(enqueueJob).mockRejectedValueOnce(new Error('queue down'))
    await expect(startDocumentMoveRun(session, { folderId: null, items: [{ kind: 'document', id: A }] })).rejects.toThrow('queue down')
    expect(updateDocumentMoveRun).toHaveBeenCalledWith('org_1', 'run_1', ['moving'], expect.objectContaining({ status: 'failed' }))
  })
})

describe('resolveDocumentMoveRun and returnDocumentMoveRun', () => {
  const conflict = {
    reason: 'name_conflict' as const,
    name: 'a.pdf',
    folderId: SITE,
    existingDocumentId: 'held',
    existingName: 'a.pdf',
    suggestedName: 'a 2.pdf',
  }

  beforeEach(() => vi.clearAllMocks())

  it('sends the answered files through the run again and records the skipped ones', async () => {
    vi.mocked(findDocumentMoveRun).mockResolvedValue(
      runRow({
        status: 'moved',
        cursor: 2,
        items: [
          { kind: 'document', id: A, from: PLANS },
          { kind: 'document', id: B, from: PLANS },
        ],
        conflicts: [
          { documentId: A, conflict },
          { documentId: B, conflict },
        ],
      })
    )
    vi.mocked(updateDocumentMoveRun).mockImplementation(async (_org, _id, _from, patch) => runRow({ ...patch }))
    await resolveDocumentMoveRun(session, 'run_1', {
      choices: [
        { documentId: A, choice: 'keep_both' },
        { documentId: B, choice: 'skip' },
      ],
    })
    expect(updateDocumentMoveRun).toHaveBeenCalledWith(
      'org_1',
      'run_1',
      ['moved'],
      expect.objectContaining({
        status: 'moving',
        conflicts: [],
        skippedIds: [B],
        items: [
          { kind: 'document', id: A, from: PLANS },
          { kind: 'document', id: B, from: PLANS },
          { kind: 'document', id: A, from: PLANS, choice: 'keep_both' },
        ],
      })
    )
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'move_items' }))
  })

  it('takes back nothing on the own shelf through a door that does not reach it', async () => {
    vi.mocked(findDocumentMoveRun).mockResolvedValueOnce(runRow({ scope: 'personal', projectId: null, moved: [{ kind: 'document', id: A, from: null }] }))
    const undo = runAsActingSession(session, () => returnDocumentMoveRun(session, 'run_1'), 'agent', { door: 'a2a', sessionSource: 'ui' })
    await expect(undo).rejects.toMatchObject({ status: 404 })
    expect(enqueueJob).not.toHaveBeenCalled()
  })

  it('answers only the requester, and only a run that waits', async () => {
    vi.mocked(findDocumentMoveRun).mockResolvedValueOnce(runRow({ requestedBy: 'someone_else' }))
    await expect(resolveDocumentMoveRun(session, 'run_1', { choices: [{ documentId: A, choice: 'skip' }] })).rejects.toMatchObject({
      status: 404,
    })
    vi.mocked(findDocumentMoveRun).mockResolvedValueOnce(runRow({ status: 'moving' }))
    await expect(resolveDocumentMoveRun(session, 'run_1', { choices: [{ documentId: A, choice: 'skip' }] })).rejects.toMatchObject({
      status: 409,
    })
  })

  it('moves everything back through return_moved_items, and refuses where nothing can go back', async () => {
    vi.mocked(findDocumentMoveRun).mockResolvedValueOnce(runRow({ status: 'moved', moved: [{ kind: 'folder', id: PLANS, from: null }] }))
    vi.mocked(updateDocumentMoveRun).mockResolvedValue(runRow({ status: 'returning' }))
    const view = await returnDocumentMoveRun(session, 'run_1')
    expect(updateDocumentMoveRun).toHaveBeenCalledWith(
      'org_1',
      'run_1',
      ['moved', 'failed'],
      expect.objectContaining({ status: 'returning', returnCursor: 0 })
    )
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'return_moved_items' }))
    expect(view.status).toBe('returning')

    vi.mocked(findDocumentMoveRun).mockResolvedValueOnce(
      runRow({ status: 'moved', moved: [{ kind: 'document', id: A, from: null, replacedInto: 'held' }] })
    )
    await expect(returnDocumentMoveRun(session, 'run_1')).rejects.toMatchObject({ status: 409 })
  })
})
