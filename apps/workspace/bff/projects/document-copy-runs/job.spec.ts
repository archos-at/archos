/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentCopyRun } from '@/lib/db/schema/document-copy-runs'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('./repository', () => ({ findDocumentCopyRun: vi.fn(), updateDocumentCopyRun: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/documents/shelf-upload', () => ({ uploadToShelf: vi.fn() }))
vi.mock('@/lib/documents/stored-copy', () => ({
  storedFileOf: vi.fn(async (_document: unknown, name: string) => new File([new Uint8Array([1, 2])], name)),
}))
vi.mock('@/lib/documents/document-edits', () => ({ deleteDocument: vi.fn() }))
vi.mock('@/lib/base-knowledge/door-guard', () => ({ refuseLicensedFileForAgent: vi.fn() }))
vi.mock('@/lib/office-shelf/service', () => ({ assertMoveKeepsOutOfStandards: vi.fn(), uploadOfficeShelfDocument: vi.fn() }))

import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { getAccessibleDocument } from '@/lib/documents/access'
import { deleteDocument } from '@/lib/documents/document-edits'
import { NameConflictError } from '@/lib/documents/name-conflict'
import { uploadToShelf } from '@/lib/documents/shelf-upload'
import { storedFileOf } from '@/lib/documents/stored-copy'
import { assertMoveKeepsOutOfStandards, uploadOfficeShelfDocument } from '@/lib/office-shelf/service'
import { IFC_IN_RESTRICTED_FOLDER } from '@/lib/projects/folder-bin-codes'
import { COPY_SLICE_ITEMS, runCopyItemsSlice, runRemoveCopiedItemsSlice } from './job'
import { findDocumentCopyRun, updateDocumentCopyRun } from './repository'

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
    status: 'ready',
    authoredBy: 'user',
    screeningOutcome: null,
    contentHash: 'h',
    screenedHash: 'h',
    storageKey: `org/${id}`,
    storageBucket: 'bucket',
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

const stored = (documentId: string, filename: string) => ({ documentId, filename, jobId: 'ingest', status: 'processing' as const })

describe('runCopyItemsSlice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentCopyRun).mockResolvedValue(runRow())
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => source(id))
  })

  it('stores each file again as a new document under its run name, into the target folder, and records the copy', async () => {
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ items: [{ id: 'a', name: 'a (Kopie).pdf', choice: 'keep_both' }] }))
    vi.mocked(uploadToShelf).mockResolvedValue(stored('copy_a', 'a (Kopie).pdf'))
    const result = await runCopyItemsSlice(session, payload)

    expect(getAccessibleDocument).toHaveBeenCalledWith(session, 'a')
    expect(storedFileOf).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), 'a (Kopie).pdf')
    expect(uploadToShelf).toHaveBeenCalledWith(
      session,
      { kind: 'project', projectId: 'p1' },
      expect.objectContaining({ folderId: 'site', onConflict: 'keep_both' })
    )
    expect(updateDocumentCopyRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['copying'],
      expect.objectContaining({ status: 'copied', cursor: 1, copied: [{ id: 'a', copyId: 'copy_a', filename: 'a (Kopie).pdf' }] }),
      { cursor: 0 }
    )
    expect(result.done).toBe(true)
  })

  it('lists a name the target holds as a conflict, a refused write by its reason, and a held file without reading it', async () => {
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

    expect(storedFileOf).toHaveBeenCalledTimes(3)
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
    expect(uploadOfficeShelfDocument).toHaveBeenCalledWith(session, expect.any(File), undefined, { folderId: 'site', onConflict: 'refuse' })
    expect(uploadToShelf).not.toHaveBeenCalled()
  })

  it('works a bounded slice and leaves the rest to the next one', async () => {
    const items = Array.from({ length: COPY_SLICE_ITEMS + 3 }, (_, index) => ({ id: `d${index}`, name: `d${index}.pdf` }))
    vi.mocked(findDocumentCopyRun).mockResolvedValue(runRow({ items }))
    vi.mocked(uploadToShelf).mockImplementation(async (_session, _shelf, input) => stored(`copy_${input.file.name}`, input.file.name))
    const result = await runCopyItemsSlice(session, payload)
    expect(uploadToShelf).toHaveBeenCalledTimes(COPY_SLICE_ITEMS)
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
