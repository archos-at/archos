/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentMoveRun } from '@/lib/db/schema/document-move-runs'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('./repository', () => ({ findDocumentMoveRun: vi.fn(), updateDocumentMoveRun: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ findDocumentForSession: vi.fn() }))
vi.mock('@/lib/documents/move-to-folder', () => ({ moveDocumentToFolder: vi.fn() }))
vi.mock('@/lib/documents/shelf-folders', () => ({ FOLDER_NAME_TAKEN: 'A folder with this name already exists here.' }))
vi.mock('@/lib/projects/folder-service', () => ({ updateProjectFolder: vi.fn() }))
vi.mock('@/lib/office-shelf/folder-service', () => ({ updateOfficeShelfFolder: vi.fn() }))
vi.mock('@/lib/office-shelf/service', () => ({ assertMoveKeepsOutOfStandards: vi.fn() }))
vi.mock('@/lib/personal-shelf/folder-service', () => ({ updatePersonalShelfFolder: vi.fn() }))
vi.mock('@/lib/projects/collection-placement', () => ({ placeProjectDocuments: vi.fn() }))

import { ForbiddenError } from '@/lib/api/errors'
import { findDocumentForSession } from '@/lib/documents/access'
import { requireShelfWrite } from '@/lib/documents/shelf-authz'
import { personalShelf } from '@/lib/documents/shelf'
import { moveDocumentToFolder } from '@/lib/documents/move-to-folder'
import { assertMoveKeepsOutOfStandards } from '@/lib/office-shelf/service'
import { updateOfficeShelfFolder } from '@/lib/office-shelf/folder-service'
import { placeProjectDocuments } from '@/lib/projects/collection-placement'
import { updateProjectFolder } from '@/lib/projects/folder-service'
import { RUN_SLICE_ITEMS } from '@/lib/projects/run-slice'
import { runMoveItemsSlice, runReturnMovedItemsSlice } from './job'
import { findDocumentMoveRun, updateDocumentMoveRun } from './repository'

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

function runRow(patch: Partial<DocumentMoveRun> = {}): DocumentMoveRun {
  return {
    id: payload.runId,
    organizationId: 'org_1',
    scope: 'project',
    projectId: 'p1',
    requestedBy: 'user_1',
    status: 'moving',
    targetFolderId: 'site',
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

const conflict = {
  reason: 'name_conflict' as const,
  name: 'held.pdf',
  folderId: 'site',
  existingDocumentId: 'holder',
  existingName: 'held.pdf',
  suggestedName: 'held 2.pdf',
}

const movedDocument = (id: string, extra: object = {}) => ({ ok: true as const, document: { id, folderId: 'site' }, ...extra })

describe('runMoveItemsSlice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentMoveRun).mockImplementation(async () => runRow())
  })

  it('moves each folder through the single folder move and each file through the single document move', async () => {
    vi.mocked(findDocumentMoveRun).mockResolvedValue(
      runRow({
        items: [
          { kind: 'folder', id: 'plans', from: null },
          { kind: 'folder', id: 'taken', from: null },
          { kind: 'folder', id: 'locked', from: null },
          { kind: 'document', id: 'ok', from: 'plans' },
          { kind: 'document', id: 'held', from: null },
          { kind: 'document', id: 'gone', from: null },
          { kind: 'document', id: 'crossing', from: null },
        ],
      })
    )
    vi.mocked(updateProjectFolder).mockImplementation(async (input) => {
      if (input.folderId === 'locked') throw new ForbiddenError()
      if (input.folderId === 'taken') return { ok: false as const, error: 'A folder with this name already exists here.' }
      return { ok: true as const, folder: {} as never }
    })
    vi.mocked(moveDocumentToFolder).mockImplementation(async (input) => {
      if (input.documentId === 'held') return { ok: false, error: 'held', conflict }
      if (input.documentId === 'gone') return { ok: false, error: 'Document not found.' }
      if (input.documentId === 'crossing') return movedDocument('crossing', { placementDue: { projectId: 'p1', collectionName: 'c' } })
      return movedDocument(input.documentId)
    })

    expect((await runMoveItemsSlice(session, payload)).done).toBe(true)

    expect(updateProjectFolder).toHaveBeenCalledWith({ projectId: 'p1', folderId: 'plans', parentId: 'site' }, session)
    expect(moveDocumentToFolder).toHaveBeenCalledWith(
      { documentId: 'ok', folderId: 'site', onConflict: undefined },
      session,
      { deferPlacement: true }
    )
    expect(placeProjectDocuments).toHaveBeenCalledWith('org_1', 'p1')
    expect(updateDocumentMoveRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['moving'],
      expect.objectContaining({
        status: 'moved',
        cursor: 7,
        moved: [
          { kind: 'folder', id: 'plans', from: null },
          { kind: 'document', id: 'ok', from: 'plans' },
          { kind: 'document', id: 'crossing', from: null },
        ],
        refusals: [
          { kind: 'folder', id: 'taken', reason: 'name_taken' },
          { kind: 'folder', id: 'locked', reason: 'forbidden' },
          { kind: 'document', id: 'gone', reason: 'gone' },
        ],
        conflicts: [{ documentId: 'held', conflict }],
      }),
      { cursor: 0 }
    )
  })

  it('sends an answered conflict with its choice, and keeps the new name a „keep both“ gave beside the old one', async () => {
    vi.mocked(findDocumentMoveRun).mockResolvedValue(
      runRow({ cursor: 1, items: [{ kind: 'document', id: 'held', from: null }, { kind: 'document', id: 'held', from: null, choice: 'keep_both' }] })
    )
    const renamedFrom = { filename: 'held.pdf', displayName: null }
    vi.mocked(moveDocumentToFolder).mockResolvedValue({ ok: true, document: { id: 'held', folderId: 'site', filename: 'held 2.pdf' }, renamedFrom })
    await runMoveItemsSlice(session, payload)
    expect(moveDocumentToFolder).toHaveBeenCalledWith(expect.objectContaining({ onConflict: 'keep_both' }), session, { deferPlacement: true })
    expect(vi.mocked(updateDocumentMoveRun).mock.calls[0][3]).toMatchObject({
      moved: [{ kind: 'document', id: 'held', from: null, filename: 'held 2.pdf', renamedFrom }],
    })
  })

  it('moves an Archiv folder through the office shelf’s own move, and keeps a file out of the standards', async () => {
    vi.mocked(findDocumentMoveRun).mockResolvedValue(
      runRow({ scope: 'office_shelf', projectId: null, items: [{ kind: 'folder', id: 'f', from: null }, { kind: 'document', id: 'd', from: null }] })
    )
    vi.mocked(updateOfficeShelfFolder).mockResolvedValue({ ok: true, folder: {} as never })
    vi.mocked(moveDocumentToFolder).mockResolvedValue(movedDocument('d'))
    await runMoveItemsSlice(session, payload)
    expect(updateOfficeShelfFolder).toHaveBeenCalledWith(session, { folderId: 'f', parentId: 'site' })
    expect(assertMoveKeepsOutOfStandards).toHaveBeenCalledWith(session, 'd', 'site')
  })

  it('works a bounded slice and asks for the next', async () => {
    const items = Array.from({ length: RUN_SLICE_ITEMS + 2 }, (_, index) => ({ kind: 'document' as const, id: `d${index}`, from: null }))
    vi.mocked(findDocumentMoveRun).mockResolvedValue(runRow({ items }))
    vi.mocked(moveDocumentToFolder).mockResolvedValue(movedDocument('x'))
    expect((await runMoveItemsSlice(session, payload)).done).toBe(false)
    expect(moveDocumentToFolder).toHaveBeenCalledTimes(RUN_SLICE_ITEMS)
    expect(vi.mocked(updateDocumentMoveRun).mock.calls[0][3]).not.toHaveProperty('status')
  })

  it('does nothing for a run of someone else or one no longer moving', async () => {
    vi.mocked(findDocumentMoveRun).mockResolvedValueOnce(runRow({ requestedBy: 'other', items: [{ kind: 'document', id: 'a', from: null }] }))
    expect((await runMoveItemsSlice(session, payload)).done).toBe(true)
    vi.mocked(findDocumentMoveRun).mockResolvedValueOnce(runRow({ status: 'moved', items: [{ kind: 'document', id: 'a', from: null }] }))
    expect((await runMoveItemsSlice(session, payload)).done).toBe(true)
    expect(moveDocumentToFolder).not.toHaveBeenCalled()
    expect(updateDocumentMoveRun).not.toHaveBeenCalled()
  })
})

describe('a folder an agent moves', () => {
  it('is still judged as the agent’s own act when the job runs, there and back', async () => {
    vi.clearAllMocks()
    vi.mocked(updateProjectFolder).mockResolvedValue({ ok: true, folder: {} as never })
    vi.mocked(findDocumentMoveRun)
      .mockResolvedValueOnce(runRow({ items: [{ kind: 'folder', id: 'plans', from: null }] }))
      .mockResolvedValueOnce(runRow({ status: 'returning', moved: [{ kind: 'folder', id: 'plans', from: null }] }))
    await runMoveItemsSlice(session, { ...payload, byAgent: true })
    await runReturnMovedItemsSlice(session, { ...payload, byAgent: true })
    expect(vi.mocked(updateProjectFolder).mock.calls.map(([input]) => input.byAgent)).toEqual([true, true])
  })
})

describe('runReturnMovedItemsSlice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentMoveRun).mockImplementation(async () => runRow())
  })

  it('moves each item back where it came from, leaves a replaced file alone, and keeps what cannot go back', async () => {
    vi.mocked(findDocumentMoveRun).mockResolvedValue(
      runRow({
        status: 'returning',
        moved: [
          { kind: 'folder', id: 'plans', from: 'old' },
          { kind: 'document', id: 'a', from: 'old' },
          { kind: 'document', id: 'b', from: null, replacedInto: 'holder' },
          { kind: 'document', id: 'c', from: 'old' },
        ],
      })
    )
    vi.mocked(updateProjectFolder).mockResolvedValue({ ok: true, folder: {} as never })
    vi.mocked(moveDocumentToFolder).mockImplementation(async (input) =>
      input.documentId === 'c' ? { ok: false, error: 'taken', conflict } : movedDocument(input.documentId)
    )

    await runReturnMovedItemsSlice(session, payload)

    expect(updateProjectFolder).toHaveBeenCalledWith({ projectId: 'p1', folderId: 'plans', parentId: 'old' }, session)
    expect(moveDocumentToFolder).toHaveBeenCalledWith(
      expect.objectContaining({ documentId: 'a', folderId: 'old', expectedFolderId: 'site' }),
      session,
      { deferPlacement: true }
    )
    expect(moveDocumentToFolder).not.toHaveBeenCalledWith(expect.objectContaining({ documentId: 'b' }), session, expect.anything())
    expect(updateDocumentMoveRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['returning'],
      expect.objectContaining({
        status: 'returned',
        returnCursor: 4,
        returned: [
          { kind: 'folder', id: 'plans', from: 'old' },
          { kind: 'document', id: 'a', from: 'old' },
        ],
        returnFailures: [{ kind: 'document', id: 'c', reason: 'name_taken' }],
      }),
      { returnCursor: 0 }
    )
  })

  it('gives a file that „keep both“ renamed its old name again, or leaves it the new one where the old is taken meanwhile', async () => {
    const renamedFrom = { filename: 'plan.pdf', displayName: 'Plan EG' }
    const moved = ['a', 'b'].map((id) => ({ kind: 'document' as const, id, from: 'old', filename: 'plan 2.pdf', renamedFrom }))
    vi.mocked(findDocumentMoveRun).mockResolvedValue(runRow({ status: 'returning', moved }))
    vi.mocked(moveDocumentToFolder).mockImplementation(async (input) =>
      input.documentId === 'b' && input.renamed ? { ok: false, error: 'taken', conflict } : movedDocument(input.documentId)
    )

    await runReturnMovedItemsSlice(session, payload)

    expect(vi.mocked(moveDocumentToFolder).mock.calls.map(([input]) => [input.documentId, input.renamed])).toEqual([
      ['a', { from: renamedFrom, to: 'plan 2.pdf' }],
      ['b', { from: renamedFrom, to: 'plan 2.pdf' }],
      ['b', undefined],
    ])
    expect(vi.mocked(updateDocumentMoveRun).mock.calls[0][3]).toMatchObject({ returned: moved, returnFailures: [] })
  })

  it('counts a file an interrupted slice already moved back as moved back, and one moved elsewhere as gone', async () => {
    const moved = ['back', 'elsewhere'].map((id) => ({ kind: 'document' as const, id, from: 'old' }))
    vi.mocked(findDocumentMoveRun).mockResolvedValue(runRow({ status: 'returning', moved }))
    vi.mocked(moveDocumentToFolder).mockResolvedValue({ ok: false, error: 'The document was moved since; it was left where it is.', movedSince: true })
    vi.mocked(findDocumentForSession).mockImplementation(async (_session, id) => ({ id, folderId: id === 'back' ? 'old' : 'colleague' }) as Document)

    await runReturnMovedItemsSlice(session, payload)

    expect(vi.mocked(updateDocumentMoveRun).mock.calls[0][3]).toMatchObject({
      returned: [moved[0]],
      returnFailures: [{ kind: 'document', id: 'elsewhere', reason: 'gone' }],
    })
  })
})

describe('a run of the job, whose session is pinned, on the requester’s own shelf', () => {
  it('moves a file there', async () => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentMoveRun).mockResolvedValue(runRow())
    vi.mocked(findDocumentMoveRun).mockResolvedValue(
      runRow({ scope: 'personal', projectId: null, items: [{ kind: 'document', id: 'mine', from: null }] })
    )
    vi.mocked(moveDocumentToFolder).mockImplementation(async (_input, writer) => {
      await requireShelfWrite(writer, personalShelf('user_1'))
      return { ok: true, document: {} } as never
    })
    await runMoveItemsSlice({ ...session, pinnedForTurn: true }, payload)
    expect(vi.mocked(updateDocumentMoveRun).mock.calls[0][3]).toMatchObject({
      moved: [{ kind: 'document', id: 'mine', from: null }],
      refusals: [],
    })
  })
})
