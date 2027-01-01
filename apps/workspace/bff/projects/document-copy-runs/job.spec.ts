/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentCopyRun } from '@/lib/db/schema/document-copy-runs'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('./repository', () => ({ findDocumentCopyRun: vi.fn(), updateDocumentCopyRun: vi.fn(), listChildFolders: vi.fn() }))
vi.mock('./folders', () => ({ createCopiedFolder: vi.fn(), readableFolders: vi.fn(), removeCopiedFolder: vi.fn() }))
vi.mock('@/lib/documents/shelf-folders', () => ({ findShelfFolder: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/shelf-upload', () => ({ uploadToShelf: vi.fn() }))
vi.mock('@/lib/documents/document-edits', () => ({ deleteDocument: vi.fn() }))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ refuseLicensedFileForAgent: vi.fn() }))
vi.mock('@/lib/office-shelf/service', () => ({
  assertMoveKeepsOutOfStandards: vi.fn(),
  isUnderStandards: vi.fn(),
  uploadOfficeShelfDocument: vi.fn(),
}))
vi.mock('@/lib/pages/working-copy', () => ({ withNewestBytes: vi.fn() }))
vi.mock('@/lib/base-knowledge/text-guard', () => ({ licenceOfDocument: vi.fn() }))

import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { getAccessibleDocument } from '@/lib/documents/access'
import { requireShelfRead, requireShelfWrite } from '@/lib/documents/shelf-authz'
import { personalShelf } from '@/lib/documents/shelf'
import { deleteDocument } from '@/lib/documents/document-edits'
import { NameConflictError } from '@/lib/documents/name-conflict'
import { uploadToShelf } from '@/lib/documents/shelf-upload'
import { withNewestBytes } from '@/lib/pages/working-copy'
import { licenceOfDocument } from '@/lib/base-knowledge/text-guard'
import { assertMoveKeepsOutOfStandards, isUnderStandards, uploadOfficeShelfDocument } from '@/lib/office-shelf/service'
import { IFC_IN_RESTRICTED_FOLDER } from '@/lib/projects/folder-bin-codes'
import { findShelfFolder } from '@/lib/documents/shelf-folders'
import { createCopiedFolder, readableFolders, removeCopiedFolder } from './folders'
import { RUN_SLICE_ITEMS } from '@/lib/projects/run-slice'
import { runCopyItemsSlice, runRemoveCopiedItemsSlice } from './job'
import { findDocumentCopyRun, listChildFolders, updateDocumentCopyRun } from './repository'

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

const payload = {
  runId: '6f1c2b8e-3d4a-4e5f-9a7b-1c2d3e4f5a6b',
  requester: { userId: 'user_1', email: 'lena@example.test', organizationMembershipId: 'om_1', role: 'member', permissions: [] },
}

function runRow(patch: Partial<DocumentCopyRun> = {}): DocumentCopyRun {
  return {
    id: payload.runId,
    organizationId: 'org_1',
    scope: 'project',
    projectId: 'p1',
    requestedBy: 'user_1',
    status: 'copying',
    targetScope: null,
    targetProjectId: null,
    targetFolderId: 'site',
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

const source = (id: string, patch: Partial<Document> = {}) =>
  ({
    id,
    status: 'completed',
    authoredBy: 'user',
    screeningOutcome: null,
    contentHash: 'h',
    screenedHash: 'h',
    fileId: `file_${id}`,
    fileSize: 2,
    contentType: 'application/pdf',
    ...patch,
  }) as Document

const conflict = {
  reason: 'name_conflict' as const,
  name: 'a.pdf',
  folderId: 'site',
  existingDocumentId: 'holder',
  existingName: 'a.pdf',
  suggestedName: 'a 2.pdf',
}

const stored = (documentId: string, filename: string) => ({ documentId, filename, status: 'uploaded' as const })

const storedSource = (id: string, name: string) => ({ name, type: 'application/pdf', size: 2, fileId: `file_${id}`, writtenBy: 'human', copyOf: { metadata: source(id).metadata } })

describe('runCopyItemsSlice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentCopyRun).mockResolvedValue(runRow())
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => source(id))
    vi.mocked(withNewestBytes).mockImplementation((document, make) => make({ fileId: `file_${document.id}`, size: 2, writtenBy: 'human' }))
  })

  it('hands each stored file on by its file id, never its bytes, as a new document under its run name in the target folder, and records the copy', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ items: [{ id: 'a', name: 'a (Kopie).pdf', choice: 'keep_both' }] }))
    vi.mocked(uploadToShelf).mockResolvedValue(stored('copy_a', 'a (Kopie).pdf'))
    const result = await runCopyItemsSlice(session, payload)

    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'a')
    expect(uploadToShelf).toHaveBeenCalledWith(session, { kind: 'project', projectId: 'p1' }, {
      file: storedSource('a', 'a (Kopie).pdf'),
      folderId: 'site',
      onConflict: 'keep_both',
    })
    expect(updateDocumentCopyRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['copying'],
      expect.objectContaining({ status: 'copied', cursor: 1, copied: [{ id: 'a', copyId: 'copy_a', filename: 'a (Kopie).pdf' }] }),
      { cursor: 0 }
    )
    expect(result.done).toBe(true)
  })

  it('copies a page with what was written last and who wrote it, not with the text that settled before', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ items: [{ id: 'page', name: 'Notiz (Kopie).md' }] }))
    vi.mocked(withNewestBytes).mockImplementation((_document, make) => make({ fileId: 'file_typed', size: 40, writtenBy: 'agent' }))
    vi.mocked(uploadToShelf).mockResolvedValue(stored('copy_page', 'Notiz (Kopie).md'))
    await runCopyItemsSlice(session, payload)
    expect(uploadToShelf).toHaveBeenCalledWith(session, expect.anything(), expect.objectContaining({ file: expect.objectContaining({ fileId: 'file_typed', size: 40, writtenBy: 'agent' }) }))
  })

  it('lists a name the target holds as a conflict, a refused write by its reason, and a held file without copying it', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      runRow({
        items: [
          { id: 'a', name: 'a.pdf' },
          { id: 'b', name: 'b.pdf' },
          { id: 'c', name: 'c.ifc' },
          { id: 'held', name: 'held.pdf' },
          { id: 'gone', name: 'gone.pdf' },
        ],
      })
    )
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => {
      if (id === 'gone') throw new NotFoundError()
      return id === 'held' ? source(id, { status: 'quarantined' }) : source(id)
    })
    vi.mocked(uploadToShelf).mockImplementation(async (_session, _shelf, input) => {
      if (input.file.name === 'a.pdf') throw new NameConflictError(conflict)
      if (input.file.name === 'b.pdf') throw new ForbiddenError()
      throw new ConflictError('no IFC here', { code: IFC_IN_RESTRICTED_FOLDER })
    })
    await runCopyItemsSlice(session, payload)

    expect(uploadToShelf).toHaveBeenCalledTimes(3)
    expect(updateDocumentCopyRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['copying'],
      expect.objectContaining({
        copied: [],
        conflicts: [{ documentId: 'a', conflict }],
        refusals: [
          { id: 'b', reason: 'forbidden' },
          { id: 'c', reason: 'ifc_restricted' },
          { id: 'held', reason: 'held' },
          { id: 'gone', reason: 'gone' },
        ],
      }),
      { cursor: 0 }
    )
  })

  it('marks a replace that landed on the holder as a Fassung, which the undo leaves alone', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ items: [{ id: 'a', name: 'a.pdf', choice: 'replace', replaces: 'holder' }] }))
    vi.mocked(uploadToShelf).mockResolvedValue(stored('holder', 'a.pdf'))
    await runCopyItemsSlice(session, payload)
    expect(updateDocumentCopyRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['copying'],
      expect.objectContaining({ copied: [{ id: 'a', copyId: 'holder', filename: 'a.pdf', replaced: true }] }),
      { cursor: 0 }
    )
  })

  it('copies on the office shelf through its own upload, after the Normen guard', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ scope: 'office_shelf', projectId: null, items: [{ id: 'a', name: 'a.pdf' }] }))
    vi.mocked(uploadOfficeShelfDocument).mockResolvedValue(stored('copy_a', 'a.pdf'))
    await runCopyItemsSlice(session, payload)
    expect(assertMoveKeepsOutOfStandards).toHaveBeenCalledWith(session, 'a', 'site')
    expect(uploadOfficeShelfDocument).toHaveBeenCalledWith(session, storedSource('a', 'a.pdf'), undefined, { folderId: 'site', onConflict: 'refuse' })
    expect(uploadToShelf).not.toHaveBeenCalled()
  })

  it('works a bounded slice and leaves the rest to the next one', async () => {
    const items = Array.from({ length: RUN_SLICE_ITEMS + 3 }, (_, index) => ({ id: `d${index}`, name: `d${index}.pdf` }))
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ items }))
    vi.mocked(uploadToShelf).mockImplementation(async (_session, _shelf, input) => stored(`copy_${input.file.name}`, input.file.name))
    const result = await runCopyItemsSlice(session, payload)
    expect(uploadToShelf).toHaveBeenCalledTimes(RUN_SLICE_ITEMS)
    expect(result.done).toBe(false)
  })

  it('ends quietly for a run that is not the requester’s or not copying', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ requestedBy: 'other', items: [{ id: 'a', name: 'a.pdf' }] }))
    expect((await runCopyItemsSlice(session, payload)).done).toBe(true)
    expect(uploadToShelf).not.toHaveBeenCalled()
  })
})

describe('runRemoveCopiedItemsSlice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentCopyRun).mockResolvedValue(runRow())
  })

  it('deletes each copy, leaves a Fassung it made, counts one already gone as removed and records a held one', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      runRow({
        status: 'removing',
        copied: [
          { id: 'a', copyId: 'copy_a', filename: 'a.pdf' },
          { id: 'b', copyId: 'holder', filename: 'b.pdf', replaced: true },
          { id: 'c', copyId: 'copy_c', filename: 'c.pdf' },
          { id: 'd', copyId: 'copy_d', filename: 'd.pdf' },
        ],
      })
    )
    vi.mocked(deleteDocument).mockImplementation(async (_session, id) => {
      if (id === 'copy_c') throw new NotFoundError()
      if (id === 'copy_d') throw new ConflictError('held', { reason: 'legal_hold' })
    })
    await runRemoveCopiedItemsSlice(session, payload)

    expect(deleteDocument).not.toHaveBeenCalledWith(session, 'holder')
    expect(updateDocumentCopyRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['removing'],
      expect.objectContaining({
        status: 'removed',
        removed: ['copy_a', 'copy_c'],
        removeFailures: [{ id: 'copy_d', reason: 'legal_hold' }],
      }),
      { removeCursor: 0 }
    )
  })
})

describe('copying folders', () => {
  const patchOf = () => vi.mocked(updateDocumentCopyRun).mock.calls[0]?.[3]

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentCopyRun).mockResolvedValue(runRow())
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => source(id))
    vi.mocked(listChildFolders).mockResolvedValue([])
    vi.mocked(readableFolders).mockResolvedValue({ folders: [], readable: () => true })
    let made = 0
    vi.mocked(createCopiedFolder).mockImplementation(async () => ({ ok: true, folder: { id: `made_${(made += 1)}` } }))
    vi.mocked(uploadToShelf).mockImplementation(async (_session, _shelf, input) => stored(`copy_${input.file.name}`, input.file.name))
  })

  it('recreates the folders and copies each file into the copy of its own folder, through the per-file path', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      runRow({
        items: [
          { kind: 'folder', id: 'plans', name: 'Pläne' },
          { kind: 'folder', id: 'drafts', name: 'Entwürfe', into: 'plans' },
          { id: 'a', name: 'a.pdf', into: 'plans' },
          { id: 'c', name: 'c.pdf', into: 'drafts' },
        ],
      })
    )
    await runCopyItemsSlice(session, payload)

    expect(createCopiedFolder).toHaveBeenNthCalledWith(1, session, { kind: 'project', projectId: 'p1' }, 'site', 'Pläne')
    expect(createCopiedFolder).toHaveBeenNthCalledWith(2, session, { kind: 'project', projectId: 'p1' }, 'made_1', 'Entwürfe')
    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'a')
    expect(uploadToShelf).toHaveBeenCalledWith(session, expect.anything(), expect.objectContaining({ folderId: 'made_1' }))
    expect(uploadToShelf).toHaveBeenCalledWith(session, expect.anything(), expect.objectContaining({ folderId: 'made_2' }))
    expect(patchOf()).toMatchObject({
      status: 'copied',
      copied: [
        { kind: 'folder', id: 'plans', copyId: 'made_1', filename: 'Pläne' },
        { kind: 'folder', id: 'drafts', copyId: 'made_2', filename: 'Entwürfe' },
        { id: 'a', copyId: 'copy_a.pdf', filename: 'a.pdf' },
        { id: 'c', copyId: 'copy_c.pdf', filename: 'c.pdf' },
      ],
    })
  })

  it('numbers a duplicated folder whose „(Kopie)“ name is taken, and holds a clash elsewhere as a conflict with its subtree waiting', async () => {
    vi.mocked(listChildFolders).mockResolvedValue([{ id: 'other', name: 'pläne (kopie)' }])
    vi.mocked(findDocumentCopyRun).mockResolvedValueOnce(runRow({ items: [{ kind: 'folder', id: 'plans', name: 'Pläne (Kopie)', choice: 'keep_both' }] }))
    await runCopyItemsSlice(session, payload)
    expect(createCopiedFolder).toHaveBeenCalledWith(session, expect.anything(), 'site', 'Pläne (Kopie) 2')

    vi.mocked(updateDocumentCopyRun).mockClear()
    vi.mocked(listChildFolders).mockResolvedValue([{ id: 'other', name: 'Pläne' }])
    vi.mocked(findDocumentCopyRun).mockResolvedValueOnce(
      runRow({ items: [{ kind: 'folder', id: 'plans', name: 'Pläne' }, { id: 'a', name: 'a.pdf', into: 'plans' }] })
    )
    await runCopyItemsSlice(session, payload)
    expect(uploadToShelf).not.toHaveBeenCalled()
    expect(patchOf()).toMatchObject({
      copied: [],
      refusals: [],
      conflicts: [
        {
          documentId: 'plans',
          conflict: { name: 'Pläne', existingDocumentId: 'other', suggestedName: 'Pläne 2', choices: ['keep_both', 'skip'] },
        },
      ],
    })
  })

  it('never names a folder the reader may not see as a conflict: the copy takes the next free name', async () => {
    vi.mocked(listChildFolders).mockResolvedValue([{ id: 'hidden', name: 'Pläne' }])
    vi.mocked(readableFolders).mockResolvedValue({ folders: [], readable: (id) => id !== 'hidden' })
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ items: [{ kind: 'folder', id: 'plans', name: 'Pläne' }] }))
    await runCopyItemsSlice(session, payload)
    expect(createCopiedFolder).toHaveBeenCalledWith(session, expect.anything(), 'site', 'Pläne 2')
    expect(patchOf()).toMatchObject({ conflicts: [] })
  })

  it('refuses a folder the target does not let the reader write into, by its reason, and copies nothing below it', async () => {
    vi.mocked(createCopiedFolder).mockRejectedValue(new ForbiddenError())
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      runRow({ items: [{ kind: 'folder', id: 'plans', name: 'Pläne' }, { id: 'a', name: 'a.pdf', into: 'plans' }] })
    )
    await runCopyItemsSlice(session, payload)
    expect(uploadToShelf).not.toHaveBeenCalled()
    expect(patchOf()).toMatchObject({ refusals: [{ kind: 'folder', id: 'plans', reason: 'forbidden' }], copied: [] })
  })

  it('undoes files first and then the folders, deepest first, and keeps a folder someone has since filled', async () => {
    vi.mocked(updateDocumentCopyRun).mockResolvedValue(runRow())
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      runRow({
        status: 'removing',
        copied: [
          { kind: 'folder', id: 'plans', copyId: 'made_1', filename: 'Pläne' },
          { kind: 'folder', id: 'drafts', copyId: 'made_2', filename: 'Entwürfe' },
          { id: 'a', copyId: 'copy_a', filename: 'a.pdf' },
        ],
      })
    )
    const order: string[] = []
    vi.mocked(deleteDocument).mockImplementation(async (_session, id) => void order.push(id))
    vi.mocked(removeCopiedFolder).mockImplementation(async (_session, _shelf, id) => {
      order.push(id)
      return id === 'made_2'
    })
    vi.mocked(findShelfFolder).mockResolvedValue({ id: 'made_1' } as Awaited<ReturnType<typeof findShelfFolder>>)
    await runRemoveCopiedItemsSlice(session, payload)

    expect(order).toEqual(['copy_a', 'made_2', 'made_1'])
    expect(patchOf()).toMatchObject({
      status: 'removed',
      removeCursor: 3,
      removed: ['copy_a', 'made_2'],
      removeFailures: [{ kind: 'folder', id: 'made_1', reason: 'not_empty' }],
    })
  })
})

describe('copying into another shelf', () => {
  const across = (patch: Partial<DocumentCopyRun> = {}) => runRow({ targetScope: 'project', targetProjectId: 'p2', targetFolderId: 'plans', ...patch })
  const patchOf = () => vi.mocked(updateDocumentCopyRun).mock.calls[0]?.[3]

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentCopyRun).mockResolvedValue(runRow())
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => source(id))
    vi.mocked(licenceOfDocument).mockResolvedValue(null)
    vi.mocked(isUnderStandards).mockResolvedValue(false)
    vi.mocked(listChildFolders).mockResolvedValue([])
    vi.mocked(readableFolders).mockResolvedValue({ folders: [], readable: () => true })
  })

  it('reads each file on its own shelf and stores the copy through the target shelf’s upload', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(across({ items: [{ id: 'a', name: 'a.pdf' }] }))
    vi.mocked(uploadToShelf).mockResolvedValue(stored('copy_a', 'a.pdf'))
    await runCopyItemsSlice(session, payload)

    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'a')
    expect(uploadToShelf).toHaveBeenCalledWith(
      session,
      { kind: 'project', projectId: 'p2' },
      expect.objectContaining({ folderId: 'plans', onConflict: 'refuse' })
    )
    expect(assertMoveKeepsOutOfStandards).not.toHaveBeenCalled()
    expect(patchOf()).toMatchObject({ copied: [{ id: 'a', copyId: 'copy_a', filename: 'a.pdf' }] })
  })

  it('stores a copy into the office shelf through its own upload', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      across({ targetScope: 'office_shelf', targetProjectId: null, items: [{ id: 'a', name: 'a.pdf' }] })
    )
    vi.mocked(uploadOfficeShelfDocument).mockResolvedValue(stored('copy_a', 'a.pdf'))
    await runCopyItemsSlice(session, payload)
    expect(uploadOfficeShelfDocument).toHaveBeenCalledWith(session, storedSource('a', 'a.pdf'), undefined, { folderId: 'plans', onConflict: 'refuse' })
    expect(uploadToShelf).not.toHaveBeenCalled()
  })

  it('refuses a licensed standard, a norm of the office’s standards, and a copy into them, without uploading', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      across({ items: [{ id: 'licensed', name: 'din.pdf' }] })
    )
    vi.mocked(licenceOfDocument).mockImplementation(async (_org, id) =>
      id === 'licensed' ? ({ licensed: true, held: false } as Awaited<ReturnType<typeof licenceOfDocument>>) : null
    )
    await runCopyItemsSlice(session, payload)
    expect(patchOf()).toMatchObject({ refusals: [{ id: 'licensed', reason: 'licensed' }] })

    vi.mocked(updateDocumentCopyRun).mockClear()
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      runRow({ scope: 'office_shelf', projectId: null, targetScope: 'project', targetProjectId: 'p2', items: [{ id: 'norm', name: 'n.pdf' }] })
    )
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => source(id, { folderId: 'standards' }))
    vi.mocked(isUnderStandards).mockImplementation(async (_session, folderId) => folderId === 'standards')
    await runCopyItemsSlice(session, payload)
    expect(patchOf()).toMatchObject({ refusals: [{ id: 'norm', reason: 'licensed' }] })

    vi.mocked(updateDocumentCopyRun).mockClear()
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      across({ targetScope: 'office_shelf', targetProjectId: null, targetFolderId: 'standards', items: [{ id: 'a', name: 'a.pdf' }] })
    )
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => source(id))
    await runCopyItemsSlice(session, payload)
    expect(patchOf()).toMatchObject({ refusals: [{ id: 'a', reason: 'forbidden' }] })
    expect(uploadToShelf).not.toHaveBeenCalled()
    expect(uploadOfficeShelfDocument).not.toHaveBeenCalled()
  })

  it('refuses a file the reader may no longer read and a file the target refuses, and lists a name the target holds', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      across({ items: [{ id: 'gone', name: 'g.pdf' }, { id: 'ro', name: 'r.pdf' }, { id: 'a', name: 'a.pdf' }] })
    )
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => {
      if (id === 'gone') throw new NotFoundError()
      return source(id)
    })
    vi.mocked(uploadToShelf).mockImplementation(async (_session, _shelf, input) => {
      if (input.file.name === 'r.pdf') throw new ForbiddenError()
      throw new NameConflictError(conflict)
    })
    await runCopyItemsSlice(session, payload)
    expect(patchOf()).toMatchObject({
      refusals: [
        { id: 'gone', reason: 'gone' },
        { id: 'ro', reason: 'forbidden' },
      ],
      conflicts: [{ documentId: 'a', conflict }],
    })
  })

  it('creates folders on the target shelf and refuses a source folder the reader can no longer read', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      across({ items: [{ kind: 'folder', id: 'plans_src', name: 'Pläne' }, { kind: 'folder', id: 'secret', name: 'Geheim' }] })
    )
    vi.mocked(readableFolders).mockResolvedValue({ folders: [], readable: (id) => id !== 'secret' })
    vi.mocked(createCopiedFolder).mockResolvedValue({ ok: true, folder: { id: 'made' } })
    await runCopyItemsSlice(session, payload)
    expect(readableFolders).toHaveBeenCalledWith(session, { kind: 'project', projectId: 'p1' })
    expect(listChildFolders).toHaveBeenCalledWith('org_1', { kind: 'project', projectId: 'p2' }, 'plans')
    expect(createCopiedFolder).toHaveBeenCalledTimes(1)
    expect(createCopiedFolder).toHaveBeenCalledWith(session, { kind: 'project', projectId: 'p2' }, 'plans', 'Pläne')
    expect(patchOf()).toMatchObject({ refusals: [{ kind: 'folder', id: 'secret', reason: 'unreadable' }] })
  })

  it('undo removes the copies from the target shelf', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      across({
        status: 'removing',
        copied: [
          { kind: 'folder', id: 'plans_src', copyId: 'made', filename: 'Pläne' },
          { id: 'a', copyId: 'copy_a', filename: 'a.pdf' },
        ],
      })
    )
    vi.mocked(removeCopiedFolder).mockResolvedValue(true)
    await runRemoveCopiedItemsSlice(session, payload)
    expect(deleteDocument).toHaveBeenCalledWith(session, 'copy_a')
    expect(removeCopiedFolder).toHaveBeenCalledWith(session, { kind: 'project', projectId: 'p2' }, 'made')
    expect(updateDocumentCopyRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['removing'],
      expect.objectContaining({ status: 'removed', removed: ['copy_a', 'made'] }),
      { removeCursor: 0 }
    )
  })
})

describe('a run of the job, whose session is pinned, that concerns the requester’s own shelf', () => {
  const pinned = (): AuthorizedSession => ({ ...session, pinnedForTurn: true })
  const PERSONAL = { scope: 'personal', projectId: null } as const

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentCopyRun).mockResolvedValue(runRow())
    vi.mocked(licenceOfDocument).mockResolvedValue(null)
    vi.mocked(getAccessibleDocument).mockImplementation(async (reader, id) => {
      await requireShelfRead(reader, personalShelf('user_1'))
      return source(id)
    })
    vi.mocked(uploadToShelf).mockImplementation(async (writer, shelf) => {
      if (shelf.kind === 'personal') await requireShelfWrite(writer, shelf)
      return stored('copy_a', 'a.pdf')
    })
    vi.mocked(withNewestBytes).mockImplementation((document, make) => make({ fileId: `file_${document.id}`, size: 2, writtenBy: 'human' }))
  })

  const copiedBy = async (patch: Partial<DocumentCopyRun>) => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ items: [{ id: 'a', name: 'a.pdf' }], ...patch }))
    await runCopyItemsSlice(pinned(), payload)
    return vi.mocked(updateDocumentCopyRun).mock.calls[0][3]
  }
  const DONE = { copied: [{ id: 'a', copyId: 'copy_a', filename: 'a.pdf' }], refusals: [] }

  it('copies from the own shelf into a project, and within the own shelf', async () => {
    expect(await copiedBy({ ...PERSONAL, targetScope: 'project', targetProjectId: 'p1' })).toMatchObject(DONE)
    vi.mocked(updateDocumentCopyRun).mockClear()
    expect(await copiedBy(PERSONAL)).toMatchObject(DONE)
  })

  it('copies from a project onto the own shelf, and takes that copy back', async () => {
    vi.mocked(getAccessibleDocument).mockImplementation(async (_reader, id) => source(id))
    expect(await copiedBy({ targetScope: 'personal', targetProjectId: null })).toMatchObject(DONE)

    vi.mocked(updateDocumentCopyRun).mockClear()
    vi.mocked(deleteDocument).mockImplementation((writer) => requireShelfWrite(writer, personalShelf('user_1')) as never)
    vi.mocked(findDocumentCopyRun).mockResolvedValue(
      runRow({ status: 'removing', targetScope: 'personal', copied: [{ id: 'a', copyId: 'copy_a', filename: 'a.pdf' }] })
    )
    await runRemoveCopiedItemsSlice(pinned(), payload)
    expect(vi.mocked(updateDocumentCopyRun).mock.calls[0][3]).toMatchObject({ removed: ['copy_a'], removeFailures: [] })
  })

  it('opens the own shelf to no run that does not concern it', async () => {
    expect(await copiedBy({ targetScope: 'project', targetProjectId: 'p2' })).toMatchObject({ copied: [], refusals: [{ id: 'a', reason: 'gone' }] })
  })
})
