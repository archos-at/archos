/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentBinRun } from '@/lib/db/schema/document-bin-runs'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('./repository', () => ({ findDocumentBinRun: vi.fn(), updateDocumentBinRun: vi.fn() }))
vi.mock('@/lib/documents/access', () => ({ findDocumentForSession: vi.fn() }))
vi.mock('@/lib/projects/document-bin', () => ({ binEntryHolding: vi.fn(), moveDocumentToBin: vi.fn(), restoreDocumentFromBin: vi.fn() }))
vi.mock('@/lib/db', () => ({ getDb: vi.fn(() => ({})) }))
vi.mock('@/lib/projects/folder-bin-repository', () => ({ findActiveBinEntry: vi.fn(), findLivingFolder: vi.fn() }))
vi.mock('@/lib/projects/folder-service', () => ({ deleteProjectFolder: vi.fn() }))
vi.mock('@/lib/personal-shelf/folder-service', () => ({ deletePersonalShelfFolder: vi.fn() }))
vi.mock('@/lib/projects/folder-bin', () => ({ restoreFolderFromBin: vi.fn() }))

import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import { findDocumentForSession } from '@/lib/documents/access'
import { getTenantContext } from '@/lib/db/tenant-context'
import { binEntryHolding, moveDocumentToBin, restoreDocumentFromBin } from '@/lib/projects/document-bin'
import { restoreFolderFromBin } from '@/lib/projects/folder-bin'
import { findActiveBinEntry, findLivingFolder } from '@/lib/projects/folder-bin-repository'
import { deleteProjectFolder } from '@/lib/projects/folder-service'
import { deletePersonalShelfFolder } from '@/lib/personal-shelf/folder-service'
import { RUN_SLICE_ITEMS } from '@/lib/projects/run-slice'
import { runBinDocumentsSlice, runRestoreBinnedDocumentsSlice } from './job'
import { findDocumentBinRun, updateDocumentBinRun } from './repository'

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

const STARTED = new Date('2026-11-16T09:00:00.000Z')
const PURGE_AFTER = new Date('2026-12-16T09:00:00.000Z')

function runRow(patch: Partial<DocumentBinRun> = {}): DocumentBinRun {
  return {
    id: payload.runId,
    organizationId: 'org_1',
    scope: 'project',
    projectId: 'p1',
    requestedBy: 'user_1',
    status: 'binning',
    documentIds: [],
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
    createdAt: STARTED,
    updatedAt: new Date(),
    finishedAt: null,
    ...patch,
  }
}

const binEntry = (documentId: string, entry: { requestedBy?: string; requestedAt?: Date } = {}) => ({
  documentId,
  requestedBy: 'user_1',
  requestedAt: new Date(STARTED.getTime() + 1000),
  purgeAfter: PURGE_AFTER,
  ...entry,
})

const doc = (id: string, status = 'completed') => ({ id, status }) as Document

describe('runBinDocumentsSlice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentBinRun).mockImplementation(async () => runRow())
    vi.mocked(findDocumentForSession).mockImplementation(async (_session, id) => doc(id))
    vi.mocked(binEntryHolding).mockResolvedValue(null)
    vi.mocked(findActiveBinEntry).mockResolvedValue(null)
  })

  it('bins each file through the single-document bin and reports every refusal with its reason', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ documentIds: ['ok', 'readonly', 'hold', 'held', 'gone', 'broken'] }))
    vi.mocked(findDocumentForSession).mockImplementation(async (_session, id) =>
      id === 'gone' ? null : doc(id, id === 'held' ? 'quarantined' : 'completed')
    )
    vi.mocked(moveDocumentToBin).mockImplementation(async (_session, id) => {
      if (id === 'readonly') throw new ForbiddenError()
      if (id === 'hold') throw new ConflictError('held', { reason: LEGAL_HOLD_REASON })
      if (id === 'broken') throw new Error('index down')
      return { documentId: id, binEntryId: 'holder', purgeAfter: '2026-12-16T09:00:00.000Z', subpages: 0, stayed: [] }
    })

    const result = await runBinDocumentsSlice(session, payload)

    expect(result.done).toBe(true)
    expect(updateDocumentBinRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['binning'],
      expect.objectContaining({
        status: 'binned',
        cursor: 6,
        binnedIds: ['ok'],
        purgeAfter: new Date('2026-12-16T09:00:00.000Z'),
        refusals: [
          { documentId: 'readonly', reason: 'forbidden' },
          { documentId: 'hold', reason: 'legal_hold' },
          { documentId: 'held', reason: 'held' },
          { documentId: 'gone', reason: 'gone' },
          { documentId: 'broken', reason: 'failed' },
        ],
      }),
      { cursor: 0 }
    )
    expect(moveDocumentToBin).not.toHaveBeenCalledWith(session, 'held')
  })

  it('works a bounded slice and asks for the next', async () => {
    const ids = Array.from({ length: RUN_SLICE_ITEMS + 3 }, (_, index) => `d${index}`)
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ documentIds: ids }))
    vi.mocked(moveDocumentToBin).mockResolvedValue({ documentId: 'x', binEntryId: 'h', purgeAfter: '2026-12-16T09:00:00.000Z', subpages: 0, stayed: [] })

    const result = await runBinDocumentsSlice(session, payload)

    expect(result.done).toBe(false)
    expect(moveDocumentToBin).toHaveBeenCalledTimes(RUN_SLICE_ITEMS)
    const patch = vi.mocked(updateDocumentBinRun).mock.calls[0][3]
    expect(patch).toMatchObject({ cursor: RUN_SLICE_ITEMS })
    expect(patch).not.toHaveProperty('status')
  })

  it('counts a page that already went along with a page of the same run, and asks for it no second time', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ documentIds: ['manual', 'inside', 'elsewhere'] }))
    vi.mocked(binEntryHolding).mockImplementation(async (_session, id) =>
      id === 'inside' ? binEntry('manual') : id === 'elsewhere' ? binEntry('another-page') : null
    )
    vi.mocked(moveDocumentToBin).mockImplementation(async (_session, id) => {
      if (id === 'elsewhere') throw new NotFoundError()
      return { documentId: id, binEntryId: 'h', purgeAfter: '2026-12-16T09:00:00.000Z', subpages: 1, stayed: [] }
    })

    await runBinDocumentsSlice(session, payload)

    expect(vi.mocked(moveDocumentToBin).mock.calls.map(([, id]) => id)).toEqual(['manual', 'elsewhere'])
    expect(vi.mocked(updateDocumentBinRun).mock.calls[0][3]).toMatchObject({
      binnedIds: ['manual', 'inside'],
      refusals: [{ documentId: 'elsewhere', reason: 'gone' }],
    })
  })

  it('counts what an interrupted slice already binned, and nothing that somebody binned before or beside it', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ folderIds: ['plans', 'old'], documentIds: ['again', 'earlier', 'colleague'] }))
    const before = { requestedAt: new Date(STARTED.getTime() - 1000) }
    vi.mocked(findActiveBinEntry).mockImplementation(async (_db, _org, id) => binEntry(id, id === 'old' ? before : {}) as never)
    vi.mocked(deleteProjectFolder).mockRejectedValue(new NotFoundError())
    vi.mocked(binEntryHolding).mockImplementation(async (_session, id) =>
      binEntry(id, id === 'earlier' ? before : id === 'colleague' ? { requestedBy: 'user_2' } : {})
    )
    vi.mocked(moveDocumentToBin).mockRejectedValue(new ConflictError('This document is already in the bin.'))

    await runBinDocumentsSlice(session, payload)

    expect(vi.mocked(updateDocumentBinRun).mock.calls[0][3]).toMatchObject({
      binnedFolderIds: ['plans'],
      folderRefusals: [{ folderId: 'old', reason: 'gone' }],
      binnedIds: ['again'],
      refusals: [
        { documentId: 'earlier', reason: 'failed' },
        { documentId: 'colleague', reason: 'failed' },
      ],
      purgeAfter: PURGE_AFTER,
    })
  })

  it('bins on the personal shelf as everywhere else, as its owner and never erases', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ scope: 'personal', projectId: null, documentIds: ['mine'] }))
    vi.mocked(findDocumentForSession).mockResolvedValue({ id: 'mine', status: 'completed' } as Document)
    let tenant: ReturnType<typeof getTenantContext>
    vi.mocked(moveDocumentToBin).mockImplementation(async () => {
      tenant = getTenantContext()
      return { documentId: 'mine', binEntryId: 'h', purgeAfter: '2026-12-16T09:00:00.000Z', subpages: 0, stayed: [] }
    })
    await runBinDocumentsSlice(session, payload)
    expect(moveDocumentToBin).toHaveBeenCalledWith(session, 'mine')
    expect(tenant).toMatchObject({ organizationId: 'org_1', userId: 'user_1' })
    expect(vi.mocked(updateDocumentBinRun).mock.calls[0][3]).toMatchObject({
      binnedIds: ['mine'],
      purgeAfter: new Date('2026-12-16T09:00:00.000Z'),
    })
  })

  it('bins each selected folder first, through the single folder delete, and keeps its refusal apart', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ folderIds: ['plans', 'locked'], documentIds: ['ok'] }))
    vi.mocked(deleteProjectFolder).mockImplementation(async (input) => {
      if (input.folderId === 'locked') throw new ForbiddenError()
      return { documentsBinned: 2, foldersBinned: 1, purgeAfter: new Date('2026-12-10T09:00:00.000Z') }
    })
    vi.mocked(moveDocumentToBin).mockResolvedValue({ documentId: 'ok', binEntryId: 'h', purgeAfter: '2026-12-16T09:00:00.000Z', subpages: 0, stayed: [] })

    await runBinDocumentsSlice(session, payload)

    expect(deleteProjectFolder).toHaveBeenCalledWith({ projectId: 'p1', folderId: 'plans' }, session)
    expect(vi.mocked(updateDocumentBinRun).mock.calls[0][3]).toMatchObject({
      status: 'binned',
      cursor: 3,
      binnedFolderIds: ['plans'],
      folderRefusals: [{ folderId: 'locked', reason: 'forbidden' }],
      binnedIds: ['ok'],
      purgeAfter: new Date('2026-12-10T09:00:00.000Z'),
    })
  })

  it('bins a folder of the personal shelf, as its single delete does there, with its restore-until date', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ scope: 'personal', projectId: null, folderIds: ['mine'] }))
    const purgeAfter = new Date('2026-12-16T09:00:00.000Z')
    vi.mocked(deletePersonalShelfFolder).mockResolvedValue({ ok: true, result: { documentsBinned: 1, foldersBinned: 1, purgeAfter } })
    await runBinDocumentsSlice(session, payload)
    expect(deletePersonalShelfFolder).toHaveBeenCalledWith(session, 'mine')
    expect(vi.mocked(updateDocumentBinRun).mock.calls[0][3]).toMatchObject({ binnedFolderIds: ['mine'], purgeAfter })
  })

  it('does nothing for a run of someone else or one no longer binning', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValueOnce(runRow({ requestedBy: 'other', documentIds: ['a'] }))
    expect((await runBinDocumentsSlice(session, payload)).done).toBe(true)
    vi.mocked(findDocumentBinRun).mockResolvedValueOnce(runRow({ status: 'binned', documentIds: ['a'] }))
    expect((await runBinDocumentsSlice(session, payload)).done).toBe(true)
    expect(moveDocumentToBin).not.toHaveBeenCalled()
    expect(updateDocumentBinRun).not.toHaveBeenCalled()
  })
})

describe('runRestoreBinnedDocumentsSlice', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(updateDocumentBinRun).mockImplementation(async () => runRow())
  })

  it('restores each binned file once, skipping those already back, and keeps the failures', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(
      runRow({ status: 'restoring', binnedIds: ['a', 'b', 'c'], restoredIds: ['a'] })
    )
    vi.mocked(restoreDocumentFromBin).mockImplementation(async (_session, id) => {
      if (id === 'c') throw new NotFoundError()
      return { documentId: id, folderId: null, restoredTo: 'original', subpages: 0 }
    })

    expect((await runRestoreBinnedDocumentsSlice(session, payload)).done).toBe(true)
    expect(restoreDocumentFromBin).toHaveBeenCalledTimes(2)
    expect(updateDocumentBinRun).toHaveBeenCalledWith(
      'org_1',
      payload.runId,
      ['restoring'],
      expect.objectContaining({ status: 'restored', restoredIds: ['a', 'b'], restoreFailures: [{ documentId: 'c', reason: 'gone' }] }),
      { cursor: 0 }
    )
  })

  it('restores the binned folders through the single folder restore', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ status: 'restoring', binnedFolderIds: ['plans'], binnedIds: ['a'] }))
    vi.mocked(restoreFolderFromBin).mockResolvedValue({ restoredTo: 'original', folders: 1, documents: 2 })
    vi.mocked(restoreDocumentFromBin).mockResolvedValue({ documentId: 'a', folderId: null, restoredTo: 'original', subpages: 0 })
    await runRestoreBinnedDocumentsSlice(session, payload)
    expect(restoreFolderFromBin).toHaveBeenCalledWith(session, { shelf: { kind: 'project', projectId: 'p1' }, folderId: 'plans' })
    expect(vi.mocked(updateDocumentBinRun).mock.calls[0][3]).toMatchObject({
      status: 'restored',
      restoredFolderIds: ['plans'],
      restoredIds: ['a'],
    })
  })

  it('counts a folder an interrupted slice already restored, and not one that is gone', async () => {
    vi.mocked(findDocumentBinRun).mockResolvedValue(runRow({ status: 'restoring', binnedFolderIds: ['back', 'purged'] }))
    vi.mocked(restoreFolderFromBin).mockRejectedValue(new NotFoundError())
    vi.mocked(findLivingFolder).mockImplementation(async (_db, _shelf, _org, id) => (id === 'back' ? ({ id } as never) : null))
    await runRestoreBinnedDocumentsSlice(session, payload)
    expect(vi.mocked(updateDocumentBinRun).mock.calls[0][3]).toMatchObject({
      restoredFolderIds: ['back'],
      folderRestoreFailures: [{ folderId: 'purged', reason: 'gone' }],
    })
  })
})
