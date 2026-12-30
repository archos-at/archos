/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runAsActingSession } from '@/lib/agent-api/acting-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentCopyRun } from '@/lib/db/schema/document-copy-runs'

vi.mock('./repository', () => ({
  findCopyCandidates: vi.fn(),
  findCopyCandidatesInFolders: vi.fn(),
  findFolderCandidates: vi.fn(),
  insertDocumentCopyRun: vi.fn(),
  findDocumentCopyRun: vi.fn(),
  updateDocumentCopyRun: vi.fn(),
  failStalledDocumentCopyRun: vi.fn(),
}))
vi.mock('@/lib/jobs-queue/enqueue', () => ({ enqueueJob: vi.fn().mockResolvedValue({ jobId: 'job' }) }))
vi.mock('@/lib/documents/shelf-authz', () => ({ requireShelfWrite: vi.fn(), requireShelfRead: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({ requireFolderWrite: vi.fn() }))
vi.mock('@/lib/office-shelf/service', () => ({ isUnderStandards: vi.fn() }))
vi.mock('@/lib/office-shelf/office-pages', () => ({ joinOfficePages: vi.fn(async () => true) }))
vi.mock('@/lib/documents/shelf-folders', () => ({ findShelfFolder: vi.fn() }))
vi.mock('./folders', async (actual) => ({ ...(await actual<typeof import('./folders')>()), readableFolders: vi.fn() }))
vi.mock('@/i18n/server', async () => {
  const { translatorFor } = await import('@/i18n/namespace')
  return { getTranslations: vi.fn(async (namespace: Parameters<typeof translatorFor>[0]) => translatorFor(namespace, 'de')) }
})

import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { requireFolderWrite } from '@/lib/authz/folder-access'
import { folderReadOnlyError } from '@/lib/authz/folder-access-rule'
import { requireShelfRead, requireShelfWrite } from '@/lib/documents/shelf-authz'
import { joinOfficePages } from '@/lib/office-shelf/office-pages'
import { isUnderStandards } from '@/lib/office-shelf/service'
import { findShelfFolder } from '@/lib/documents/shelf-folders'
import { enqueueJob } from '@/lib/jobs-queue/enqueue'
import { readableFolders } from './folders'
import {
  findCopyCandidates,
  findCopyCandidatesInFolders,
  findDocumentCopyRun,
  findFolderCandidates,
  insertDocumentCopyRun,
  updateDocumentCopyRun,
  type CopyCandidate,
} from './repository'
import { documentCopyRunView, removeDocumentCopyRun, resolveDocumentCopyRun, startDocumentCopyRun } from './service'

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

function runRow(patch: Partial<DocumentCopyRun> = {}): DocumentCopyRun {
  return {
    id: 'run_1',
    organizationId: 'org_1',
    scope: 'project',
    projectId: PROJECT,
    requestedBy: 'user_1',
    status: 'copying',
    targetScope: null,
    targetProjectId: null,
    targetFolderId: SITE,
    items: [],
    cursor: 0,
    copied: [],
    refusals: [],
    conflicts: [],
    skippedIds: [],
    removeCursor: 0,
    removed: [],
    removeFailures: [],
    jobId: 'job_1',
    createdAt: new Date(),
    updatedAt: new Date(),
    finishedAt: null,
    ...patch,
  }
}

const projectDoc = (id: string, folderId: string | null, filename: string, displayName: string | null = null): CopyCandidate => ({
  id,
  organizationId: 'org_1',
  scope: 'project',
  projectId: PROJECT,
  ownerUserId: null,
  folderId,
  filename,
  displayName,
  contentType: null,
  authoredBy: 'user',
})

const shelvesAskedToWrite = () => vi.mocked(requireShelfWrite).mock.calls.map(([, shelf]) => shelf)

describe('startDocumentCopyRun', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(findCopyCandidates).mockResolvedValue([])
    vi.mocked(findFolderCandidates).mockResolvedValue([])
    vi.mocked(findCopyCandidatesInFolders).mockResolvedValue([])
    vi.mocked(findShelfFolder).mockResolvedValue({ id: SITE, path: 'Baustelle' } as Awaited<ReturnType<typeof findShelfFolder>>)
    vi.mocked(insertDocumentCopyRun).mockImplementation(async (run) => runRow({ ...run, jobId: run.jobId ?? null }))
  })

  it('checks the shelf write, names a copy in its own folder „(Kopie)“, keeps the name elsewhere, and enqueues copy_items', async () => {
    vi.mocked(findCopyCandidates).mockResolvedValue([projectDoc(A, SITE, 'Grundriss.pdf'), projectDoc(B, PLANS, 'b.pdf', 'Schnitt')])
    const view = await startDocumentCopyRun(session, { folderId: SITE, documentIds: [A, B, HIDDEN] })

    expect(findCopyCandidates).toHaveBeenCalledWith('org_1', 'user_1', [A, B, HIDDEN])
    expect(shelvesAskedToWrite()).toEqual([{ kind: 'project', projectId: PROJECT }])
    expect(insertDocumentCopyRun).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'project',
        projectId: PROJECT,
        targetFolderId: SITE,
        items: [
          { id: A, name: 'Grundriss (Kopie).pdf', choice: 'keep_both' },
          { id: B, name: 'Schnitt.pdf' },
        ],
        refusals: [{ id: HIDDEN, reason: 'gone' }],
      })
    )
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'copy_items', organizationId: 'org_1' }))
    expect(view).toMatchObject({ status: 'copying', total: 3, folderId: SITE })
  })

  it('refuses files of two shelves, a target that is not on the shelf, and nothing visible at all', async () => {
    vi.mocked(findCopyCandidates).mockResolvedValue([projectDoc(A, null, 'a.pdf'), { ...projectDoc(B, null, 'b.pdf'), scope: 'office_shelf', projectId: null }])
    await expect(startDocumentCopyRun(session, { folderId: SITE, documentIds: [A, B] })).rejects.toMatchObject({ status: 400 })
    vi.mocked(findCopyCandidates).mockResolvedValue([projectDoc(A, null, 'a.pdf')])
    vi.mocked(findShelfFolder).mockResolvedValue(undefined as unknown as Awaited<ReturnType<typeof findShelfFolder>>)
    await expect(startDocumentCopyRun(session, { folderId: SITE, documentIds: [A] })).rejects.toMatchObject({ status: 404 })
    vi.mocked(findCopyCandidates).mockResolvedValue([])
    await expect(startDocumentCopyRun(session, { folderId: null, documentIds: [HIDDEN] })).rejects.toMatchObject({ status: 404 })
    expect(insertDocumentCopyRun).not.toHaveBeenCalled()
  })

  it('lets the shelf write check refuse before anything is recorded', async () => {
    vi.mocked(findCopyCandidates).mockResolvedValue([projectDoc(A, null, 'a.pdf')])
    vi.mocked(requireShelfWrite).mockRejectedValueOnce(new ForbiddenError())
    await expect(startDocumentCopyRun(session, { folderId: null, documentIds: [A] })).rejects.toMatchObject({ status: 403 })
    expect(insertDocumentCopyRun).not.toHaveBeenCalled()
  })

  it('marks the run failed when its job cannot be queued', async () => {
    vi.mocked(findCopyCandidates).mockResolvedValue([projectDoc(A, null, 'a.pdf')])
    vi.mocked(enqueueJob).mockRejectedValueOnce(new Error('queue down'))
    await expect(startDocumentCopyRun(session, { folderId: null, documentIds: [A] })).rejects.toThrow('queue down')
    expect(updateDocumentCopyRun).toHaveBeenCalledWith('org_1', 'run_1', ['copying'], expect.objectContaining({ status: 'failed' }))
  })
})

describe('documentCopyRunView', () => {
  it('says which of the copies are folders', () => {
    const copied = [
      { kind: 'folder' as const, id: PLANS, copyId: 'copy_plans', filename: 'Pläne' },
      { id: A, copyId: 'copy_a', filename: 'a.pdf' },
    ]
    expect(documentCopyRunView(runRow({ copied })).copied).toEqual(copied)
  })
})

const DRAFTS = '6b5c4d3e-2f1a-4b0c-9d8e-7f6a5b4c3d2e'
const SECRET = '7c6d5e4f-3a2b-4c1d-8e9f-0a1b2c3d4e5f'
const C = '8d7e6f5a-4b3c-4d2e-9f0a-1b2c3d4e5f6a'

const shelfFolder = (id: string, parentId: string | null, name: string, path: string) => ({ id, parentId, name, path })
const PROJECT_FOLDERS = [
  shelfFolder(PLANS, null, 'Pläne', 'Pläne'),
  shelfFolder(DRAFTS, PLANS, 'Entwürfe', 'Pläne/Entwürfe'),
  shelfFolder(SECRET, PLANS, 'Geheim', 'Pläne/Geheim'),
  shelfFolder(SITE, null, 'Baustelle', 'Baustelle'),
]
const folderCandidate = (id: string, parentId: string | null, path: string) => ({
  id,
  scope: 'project',
  projectId: PROJECT,
  ownerUserId: null,
  parentId,
  path,
})

describe('startDocumentCopyRun with folders', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(findCopyCandidates).mockResolvedValue([])
    vi.mocked(findFolderCandidates).mockResolvedValue([folderCandidate(PLANS, null, 'Pläne')])
    vi.mocked(findCopyCandidatesInFolders).mockResolvedValue([])
    vi.mocked(readableFolders).mockResolvedValue({ folders: PROJECT_FOLDERS, readable: (id) => id !== SECRET })
    vi.mocked(findShelfFolder).mockImplementation(async (_shelf, _org, id) => {
      const folder = PROJECT_FOLDERS.find((entry) => entry.id === id)
      return folder as Awaited<ReturnType<typeof findShelfFolder>>
    })
    vi.mocked(insertDocumentCopyRun).mockImplementation(async (run) => runRow({ ...run, jobId: run.jobId ?? null }))
  })

  it('copies a folder with its subtree: folders first, each file into the copy of its folder, a subfolder the reader may not read refused without its name', async () => {
    vi.mocked(findCopyCandidates).mockResolvedValue([projectDoc(A, PLANS, 'a.pdf')])
    vi.mocked(findCopyCandidatesInFolders).mockResolvedValue([projectDoc(A, PLANS, 'a.pdf'), projectDoc(C, DRAFTS, 'c.pdf')])
    const view = await startDocumentCopyRun(session, { folderId: SITE, documentIds: [A], folderIds: [PLANS] })

    expect(findCopyCandidatesInFolders).toHaveBeenCalledWith('org_1', 'user_1', { kind: 'project', projectId: PROJECT }, [PLANS, DRAFTS], 1001)
    const inserted = vi.mocked(insertDocumentCopyRun).mock.calls[0]?.[0]
    expect(inserted?.items).toEqual([
      { kind: 'folder', id: PLANS, name: 'Pläne' },
      { kind: 'folder', id: DRAFTS, name: 'Entwürfe', into: PLANS },
      { id: A, name: 'a.pdf', into: PLANS },
      { id: C, name: 'c.pdf', into: DRAFTS },
    ])
    expect(inserted?.refusals).toEqual([{ kind: 'folder', id: SECRET, reason: 'unreadable' }])
    expect(JSON.stringify(view)).not.toContain('Geheim')
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'copy_items' }))
  })

  it('names a folder copied into its own parent „<Name> (Kopie)“ and lets the run number it', async () => {
    await startDocumentCopyRun(session, { folderId: null, documentIds: [], folderIds: [PLANS] })
    expect(vi.mocked(insertDocumentCopyRun).mock.calls[0]?.[0].items?.[0]).toEqual({
      kind: 'folder',
      id: PLANS,
      name: 'Pläne (Kopie)',
      choice: 'keep_both',
    })
  })

  it('refuses copying a folder into itself or below it, and copies nothing of it', async () => {
    for (const target of [PLANS, DRAFTS]) {
      vi.mocked(insertDocumentCopyRun).mockClear()
      await startDocumentCopyRun(session, { folderId: target, documentIds: [], folderIds: [PLANS] })
      const inserted = vi.mocked(insertDocumentCopyRun).mock.calls[0]?.[0]
      expect(inserted?.items).toEqual([])
      expect(inserted?.refusals).toEqual([{ kind: 'folder', id: PLANS, reason: 'into_itself' }])
    }
  })

  it('refuses a folder the reader may not read as gone, and refuses everything when the folders hold more than the cap', async () => {
    vi.mocked(findFolderCandidates).mockResolvedValue([folderCandidate(SECRET, PLANS, 'Pläne/Geheim')])
    await startDocumentCopyRun(session, { folderId: SITE, documentIds: [], folderIds: [SECRET] })
    expect(vi.mocked(insertDocumentCopyRun).mock.calls[0]?.[0].refusals).toEqual([{ kind: 'folder', id: SECRET, reason: 'gone' }])

    vi.mocked(insertDocumentCopyRun).mockClear()
    vi.mocked(findFolderCandidates).mockResolvedValue([folderCandidate(PLANS, null, 'Pläne')])
    vi.mocked(findCopyCandidates).mockResolvedValue([projectDoc(B, SITE, 'b.pdf')])
    const many = Array.from({ length: 1001 }, (_, index) => projectDoc(`doc-${index}`, DRAFTS, `${index}.pdf`))
    vi.mocked(findCopyCandidatesInFolders).mockResolvedValue(many)
    await startDocumentCopyRun(session, { folderId: SITE, documentIds: [B], folderIds: [PLANS] })
    const inserted = vi.mocked(insertDocumentCopyRun).mock.calls[0]?.[0]
    expect(inserted?.items).toEqual([])
    expect(inserted?.refusals).toEqual([
      { kind: 'folder', id: PLANS, reason: 'too_many' },
      { id: B, reason: 'too_many' },
    ])
  })
})

describe('resolveDocumentCopyRun and removeDocumentCopyRun', () => {
  const conflict = {
    reason: 'name_conflict' as const,
    name: 'a.pdf',
    folderId: SITE,
    existingDocumentId: 'holder',
    existingName: 'a.pdf',
    suggestedName: 'a 2.pdf',
  }

  beforeEach(() => vi.clearAllMocks())

  it('sends the answered files through the run again, remembering which document a replace becomes a Fassung of', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      runRow({
        status: 'copied',
        cursor: 2,
        items: [
          { id: A, name: 'a.pdf' },
          { id: B, name: 'b.pdf' },
        ],
        conflicts: [
          { documentId: A, conflict },
          { documentId: B, conflict: { ...conflict, name: 'b.pdf' } },
        ],
      })
    )
    vi.mocked(updateDocumentCopyRun).mockImplementation(async (_org, _id, _from, patch) => runRow({ ...patch }))
    await resolveDocumentCopyRun(session, 'run_1', {
      choices: [
        { documentId: A, choice: 'replace' },
        { documentId: B, choice: 'skip' },
      ],
    })
    expect(updateDocumentCopyRun).toHaveBeenCalledWith(
      'org_1',
      'run_1',
      ['copied'],
      expect.objectContaining({
        status: 'copying',
        conflicts: [],
        skippedIds: [B],
        items: [
          { id: A, name: 'a.pdf' },
          { id: B, name: 'b.pdf' },
          { id: A, name: 'a.pdf', choice: 'replace', replaces: 'holder' },
        ],
      })
    )
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'copy_items' }))
  })

  it('sends a folder answered „keep both“ through the run again with its subtree, and never replaces a folder', async () => {
    const items = [
      { kind: 'folder' as const, id: PLANS, name: 'Pläne' },
      { kind: 'folder' as const, id: DRAFTS, name: 'Entwürfe', into: PLANS },
      { id: C, name: 'c.pdf', into: DRAFTS },
      { id: B, name: 'b.pdf' },
    ]
    const waiting = runRow({ status: 'copied', cursor: 4, items, conflicts: [{ documentId: PLANS, conflict: { ...conflict, name: 'Pläne' } }] })
    vi.mocked(findDocumentCopyRun).mockResolvedValue(waiting)
    vi.mocked(updateDocumentCopyRun).mockImplementation(async (_org, _id, _from, patch) => runRow({ ...patch }))
    await resolveDocumentCopyRun(session, 'run_1', { choices: [{ documentId: PLANS, choice: 'keep_both' }] })
    expect(updateDocumentCopyRun).toHaveBeenCalledWith(
      'org_1',
      'run_1',
      ['copied'],
      expect.objectContaining({
        items: [...items, { kind: 'folder', id: PLANS, name: 'Pläne', choice: 'keep_both' }, items[1], items[2]],
      })
    )
    await expect(resolveDocumentCopyRun(session, 'run_1', { choices: [{ documentId: PLANS, choice: 'replace' }] })).rejects.toMatchObject({
      status: 400,
    })
  })

  it('keeps an answered file of a copied folder inside the copy of that folder', async () => {
    const items = [
      { kind: 'folder' as const, id: PLANS, name: 'Pläne' },
      { id: A, name: 'a.pdf', into: PLANS },
      { id: B, name: 'b.pdf', into: PLANS },
    ]
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      runRow({ status: 'copied', cursor: 3, items, conflicts: [{ documentId: A, conflict }, { documentId: B, conflict: { ...conflict, name: 'b.pdf' } }] })
    )
    vi.mocked(updateDocumentCopyRun).mockImplementation(async (_org, _id, _from, patch) => runRow({ ...patch }))
    await resolveDocumentCopyRun(session, 'run_1', {
      choices: [
        { documentId: A, choice: 'replace' },
        { documentId: B, choice: 'keep_both' },
      ],
    })
    expect(vi.mocked(updateDocumentCopyRun).mock.calls[0][3].items?.slice(items.length)).toEqual([
      { id: A, name: 'a.pdf', into: PLANS, choice: 'replace', replaces: 'holder' },
      { id: B, name: 'b.pdf', into: PLANS, choice: 'keep_both' },
    ])
  })

  it('takes back nothing on the own shelf through a door that does not reach it', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValueOnce(runRow({ targetScope: 'personal', copied: [{ id: A, copyId: 'copy_a', filename: 'a.pdf' }] }))
    const undo = runAsActingSession(session, () => removeDocumentCopyRun(session, 'run_1'), 'agent', { door: 'a2a', sessionSource: 'ui' })
    await expect(undo).rejects.toMatchObject({ status: 404 })
    expect(enqueueJob).not.toHaveBeenCalled()
  })

  it('answers only the requester, and only a run that waits', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValueOnce(runRow({ requestedBy: 'someone_else' }))
    await expect(resolveDocumentCopyRun(session, 'run_1', { choices: [{ documentId: A, choice: 'skip' }] })).rejects.toMatchObject({
      status: 404,
    })
    vi.mocked(findDocumentCopyRun).mockResolvedValueOnce(runRow({ status: 'copying' }))
    await expect(resolveDocumentCopyRun(session, 'run_1', { choices: [{ documentId: A, choice: 'skip' }] })).rejects.toMatchObject({
      status: 409,
    })
  })

  it('deletes the copies through remove_copied_items, and refuses where every copy became a Fassung', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValueOnce(runRow({ status: 'copied', copied: [{ id: A, copyId: 'copy_a', filename: 'a.pdf' }] }))
    vi.mocked(updateDocumentCopyRun).mockResolvedValue(runRow({ status: 'removing' }))
    const view = await removeDocumentCopyRun(session, 'run_1')
    expect(updateDocumentCopyRun).toHaveBeenCalledWith(
      'org_1',
      'run_1',
      ['copied', 'failed'],
      expect.objectContaining({ status: 'removing', removeCursor: 0 })
    )
    expect(enqueueJob).toHaveBeenCalledWith(expect.objectContaining({ kind: 'remove_copied_items' }))
    expect(view.status).toBe('removing')

    vi.mocked(findDocumentCopyRun).mockResolvedValueOnce(
      runRow({ status: 'copied', copied: [{ id: A, copyId: 'holder', filename: 'a.pdf', replaced: true }] })
    )
    await expect(removeDocumentCopyRun(session, 'run_1')).rejects.toMatchObject({ status: 409 })
  })
})

const OTHER = '9e8f7a6b-5c4d-4e3f-8a1b-2c3d4e5f6a7b'
const OTHER_PLANS = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'

describe('startDocumentCopyRun into another shelf', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(findCopyCandidates).mockResolvedValue([projectDoc(A, null, 'a.pdf')])
    vi.mocked(findFolderCandidates).mockResolvedValue([])
    vi.mocked(findCopyCandidatesInFolders).mockResolvedValue([])
    vi.mocked(isUnderStandards).mockResolvedValue(false)
    vi.mocked(findShelfFolder).mockResolvedValue({ id: OTHER_PLANS, path: 'Pläne' } as Awaited<ReturnType<typeof findShelfFolder>>)
    vi.mocked(insertDocumentCopyRun).mockImplementation(async (run) => runRow({ ...run, jobId: run.jobId ?? null }))
  })

  it('checks a read of the source and a write of the target folder, keeps the name, and records both shelves', async () => {
    const target = { scope: 'project' as const, projectId: OTHER }
    const view = await startDocumentCopyRun(session, { folderId: OTHER_PLANS, documentIds: [A], target })

    expect(requireShelfRead).toHaveBeenCalledWith(session, { kind: 'project', projectId: PROJECT })
    expect(shelvesAskedToWrite()).toEqual([{ kind: 'project', projectId: OTHER }])
    expect(requireFolderWrite).toHaveBeenCalledWith(session, OTHER, [OTHER_PLANS])
    expect(findShelfFolder).toHaveBeenCalledWith({ kind: 'project', projectId: OTHER }, 'org_1', OTHER_PLANS)
    expect(insertDocumentCopyRun).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'project',
        projectId: PROJECT,
        targetScope: 'project',
        targetProjectId: OTHER,
        items: [{ id: A, name: 'a.pdf' }],
      })
    )
    expect(view).toMatchObject({ target, folderId: OTHER_PLANS })
  })

  it('copies to the top of another shelf without the „(Kopie)“ name a copy beside itself gets', async () => {
    await startDocumentCopyRun(session, { folderId: null, documentIds: [A], target: { scope: 'personal' } })
    expect(shelvesAskedToWrite()).toEqual([{ kind: 'personal', userId: 'user_1' }])
    expect(insertDocumentCopyRun).toHaveBeenCalledWith(
      expect.objectContaining({ targetScope: 'personal', targetProjectId: null, items: [{ id: A, name: 'a.pdf' }] })
    )
  })

  it('refuses a source the reader may not read, a target they may not write, a project of another organization, and a read-only folder', async () => {
    const target = { scope: 'project' as const, projectId: OTHER }
    vi.mocked(requireShelfRead).mockRejectedValueOnce(new NotFoundError())
    await expect(startDocumentCopyRun(session, { folderId: null, documentIds: [A], target })).rejects.toMatchObject({ status: 404 })
    vi.mocked(requireShelfWrite).mockRejectedValueOnce(new ForbiddenError())
    await expect(startDocumentCopyRun(session, { folderId: null, documentIds: [A], target })).rejects.toMatchObject({ status: 403 })
    vi.mocked(requireShelfWrite).mockRejectedValueOnce(new NotFoundError())
    await expect(startDocumentCopyRun(session, { folderId: null, documentIds: [A], target })).rejects.toMatchObject({ status: 404 })
    vi.mocked(requireFolderWrite).mockRejectedValueOnce(folderReadOnlyError())
    await expect(startDocumentCopyRun(session, { folderId: OTHER_PLANS, documentIds: [A], target })).rejects.toMatchObject({ status: 403 })
    expect(insertDocumentCopyRun).not.toHaveBeenCalled()
  })

  it('refuses a personal source of another person even when the target is the reader’s own shelf', async () => {
    vi.mocked(findCopyCandidates).mockResolvedValue([{ ...projectDoc(A, null, 'a.pdf'), scope: 'personal', projectId: null, ownerUserId: 'user_2' }])
    await expect(
      startDocumentCopyRun(session, { folderId: null, documentIds: [A], target: { scope: 'office_shelf' } })
    ).rejects.toMatchObject({ status: 404 })
    expect(insertDocumentCopyRun).not.toHaveBeenCalled()
  })

  it('copies pages only where every file is one and no folder goes along', async () => {
    const concernsPagesOnly = async (folderIds: string[] = []) => {
      await startDocumentCopyRun(session, { folderId: null, documentIds: [A], folderIds, target: { scope: 'office_shelf' } })
      return vi.mocked(requireShelfWrite).mock.lastCall?.[2]?.()
    }
    vi.mocked(findCopyCandidates).mockResolvedValue([{ ...projectDoc(A, null, 'Handbuch.md'), contentType: 'text/markdown' }])
    expect(await concernsPagesOnly()).toBe(true)
    expect(joinOfficePages).toHaveBeenCalledWith('org_1', [{ name: 'Handbuch.md', type: 'text/markdown' }], null)
    vi.mocked(joinOfficePages).mockResolvedValueOnce(false)
    expect(await concernsPagesOnly()).toBe(false)
    vi.mocked(findFolderCandidates).mockResolvedValue([folderCandidate(PLANS, null, 'Pläne')])
    expect(await concernsPagesOnly([PLANS])).toBe(false)
  })

  it('refuses a copy into the office’s standards, which take a file only as a norm', async () => {
    vi.mocked(isUnderStandards).mockResolvedValue(true)
    await expect(
      startDocumentCopyRun(session, { folderId: OTHER_PLANS, documentIds: [A], target: { scope: 'office_shelf' } })
    ).rejects.toMatchObject({ status: 422 })
    expect(shelvesAskedToWrite()).toEqual([{ kind: 'office_shelf' }])
    expect(insertDocumentCopyRun).not.toHaveBeenCalled()
  })

  it('copies a folder across without „(Kopie)“ and refuses an unreadable subfolder by its id alone', async () => {
    vi.mocked(findCopyCandidates).mockResolvedValue([])
    vi.mocked(findFolderCandidates).mockResolvedValue([folderCandidate(PLANS, null, 'Pläne')])
    vi.mocked(readableFolders).mockResolvedValue({ folders: PROJECT_FOLDERS, readable: (id) => id !== SECRET })
    const view = await startDocumentCopyRun(session, { folderId: null, documentIds: [], folderIds: [PLANS], target: { scope: 'personal' } })
    const inserted = vi.mocked(insertDocumentCopyRun).mock.calls[0]?.[0]
    expect(readableFolders).toHaveBeenCalledWith(session, { kind: 'project', projectId: PROJECT })
    expect(inserted?.items?.[0]).toEqual({ kind: 'folder', id: PLANS, name: 'Pläne' })
    expect(inserted?.refusals).toEqual([{ kind: 'folder', id: SECRET, reason: 'unreadable' }])
    expect(JSON.stringify(view)).not.toContain('Geheim')
  })
})
