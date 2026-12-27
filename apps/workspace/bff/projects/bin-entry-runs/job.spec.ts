/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { BinEntryRun } from '@/lib/db/schema/bin-entry-runs'

vi.mock('./repository', () => ({ findBinEntryRun: vi.fn(), updateBinEntryRun: vi.fn() }))
vi.mock('@/lib/db', () => ({ getDb: vi.fn(() => ({})) }))
vi.mock('@/lib/projects/document-bin', () => ({ restoreDocumentFromBin: vi.fn() }))
vi.mock('@/lib/projects/folder-bin', () => ({ purgeFolderFromBinNow: vi.fn(), restoreFolderFromBin: vi.fn() }))
vi.mock('@/lib/projects/folder-bin-repository', () => ({ findActiveBinEntry: vi.fn(), findLatestBinEntry: vi.fn() }))
vi.mock('@/lib/projects/document-bin-runs/job', async () => {
  const shelf = await import('@/lib/documents/shelf')
  return {
    shelfOfRun: (run: { scope: string; projectId: string | null; requestedBy: string }) =>
      run.scope === 'project' ? shelf.projectShelf(run.projectId ?? '') : run.scope === 'office_shelf' ? shelf.OFFICE_SHELF : shelf.personalShelf(run.requestedBy),
  }
})
vi.mock('@/lib/documents/personal-shelf-door', () => ({ admitPersonalShelfForTurn: vi.fn() }))

import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { LEGAL_HOLD_REASON } from '@/lib/compliance/legal-hold-codes'
import { getTenantContext } from '@/lib/db/tenant-context'
import { admitPersonalShelfForTurn } from '@/lib/documents/personal-shelf-door'
import { restoreDocumentFromBin } from '@/lib/projects/document-bin'
import { purgeFolderFromBinNow, restoreFolderFromBin } from '@/lib/projects/folder-bin'
import { FOLDER_NAME_TAKEN_REASON } from '@/lib/projects/folder-bin-codes'
import { findActiveBinEntry, findLatestBinEntry } from '@/lib/projects/folder-bin-repository'
import { RUN_SLICE_ITEMS } from '@/lib/projects/run-slice'
import { runPurgeBinEntriesSlice, runRestoreBinEntriesSlice } from './job'
import { findBinEntryRun, updateBinEntryRun } from './repository'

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

function runRow(patch: Partial<BinEntryRun> = {}): BinEntryRun {
  return {
    id: payload.runId,
    organizationId: 'org_1',
    scope: 'project',
    projectId: 'p1',
    requestedBy: 'user_1',
    kind: 'purge',
    status: 'running',
    entryIds: [],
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

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(updateBinEntryRun).mockResolvedValue(runRow())
  vi.mocked(findActiveBinEntry).mockResolvedValue(null)
})

describe('purge_bin_entries', () => {
  it('purges each entry through the single purge and records a legal hold apart, never skipping it silently', async () => {
    vi.mocked(findBinEntryRun).mockResolvedValue(runRow({ entryIds: ['a', 'held', 'b'] }))
    vi.mocked(purgeFolderFromBinNow).mockImplementation(async (_session, input) => {
      if (input.folderId === 'held') throw new ConflictError('held', { reason: LEGAL_HOLD_REASON })
      return { status: 'purged', counts: {} as never, traceConversationIds: [] }
    })

    const result = await runPurgeBinEntriesSlice(session, payload)

    expect(result.done).toBe(true)
    expect(purgeFolderFromBinNow).toHaveBeenCalledWith(session, { shelf: { kind: 'project', projectId: 'p1' }, folderId: 'a' })
    expect(vi.mocked(updateBinEntryRun).mock.calls[0][3]).toMatchObject({
      cursor: 3,
      doneIds: ['a', 'b'],
      refusals: [{ folderId: 'held', reason: 'legal_hold' }],
      status: 'done',
    })
    expect(vi.mocked(updateBinEntryRun).mock.calls[0][4]).toEqual({ cursor: 0 })
  })

  it('works a bounded slice and leaves the rest for the next', async () => {
    const ids = Array.from({ length: RUN_SLICE_ITEMS + 2 }, (_, index) => `e${index}`)
    vi.mocked(findBinEntryRun).mockResolvedValue(runRow({ entryIds: ids }))
    expect((await runPurgeBinEntriesSlice(session, payload)).done).toBe(false)
    expect(purgeFolderFromBinNow).toHaveBeenCalledTimes(RUN_SLICE_ITEMS)
    expect(vi.mocked(updateBinEntryRun).mock.calls[0][3]).not.toHaveProperty('status')
  })

  it('works a personal bin as its owner, with the personal shelf door admitted for the run', async () => {
    vi.mocked(findBinEntryRun).mockResolvedValue(runRow({ scope: 'personal', projectId: null, entryIds: ['mine'] }))
    let tenant: ReturnType<typeof getTenantContext>
    vi.mocked(purgeFolderFromBinNow).mockImplementation(async () => {
      tenant = getTenantContext()
      return { status: 'purged', counts: {} as never, traceConversationIds: [] }
    })
    await runPurgeBinEntriesSlice(session, payload)
    expect(purgeFolderFromBinNow).toHaveBeenCalledWith(session, { shelf: { kind: 'personal', userId: 'user_1' }, folderId: 'mine' })
    expect(tenant).toMatchObject({ organizationId: 'org_1', userId: 'user_1' })
    expect(admitPersonalShelfForTurn).toHaveBeenCalledWith(session)
  })

  it('does nothing for a run of someone else, of the other kind, or no longer running', async () => {
    vi.mocked(findBinEntryRun).mockResolvedValueOnce(runRow({ requestedBy: 'other', entryIds: ['a'] }))
    expect((await runPurgeBinEntriesSlice(session, payload)).done).toBe(true)
    vi.mocked(findBinEntryRun).mockResolvedValueOnce(runRow({ kind: 'restore', entryIds: ['a'] }))
    expect((await runPurgeBinEntriesSlice(session, payload)).done).toBe(true)
    vi.mocked(findBinEntryRun).mockResolvedValueOnce(runRow({ status: 'done', entryIds: ['a'] }))
    expect((await runPurgeBinEntriesSlice(session, payload)).done).toBe(true)
    expect(purgeFolderFromBinNow).not.toHaveBeenCalled()
    expect(admitPersonalShelfForTurn).not.toHaveBeenCalled()
  })
})

describe('restore_bin_entries', () => {
  it('restores a folder entry as a folder and a single file as the document, and names each refusal', async () => {
    vi.mocked(findBinEntryRun).mockResolvedValue(runRow({ kind: 'restore', scope: 'office_shelf', projectId: null, entryIds: ['f', 'holder', 'taken', 'locked'] }))
    vi.mocked(findActiveBinEntry).mockImplementation(async (_db, _org, folderId) =>
      folderId === 'holder' ? ({ payload: { documentId: 'd1' } } as never) : null
    )
    vi.mocked(restoreFolderFromBin).mockImplementation(async (_session, input) => {
      if (input.folderId === 'taken') throw new ConflictError('taken', { reason: FOLDER_NAME_TAKEN_REASON })
      if (input.folderId === 'locked') throw new ForbiddenError()
      return { restoredTo: 'original', folders: 1, documents: 0 }
    })

    await runRestoreBinEntriesSlice(session, payload)

    expect(restoreFolderFromBin).toHaveBeenCalledWith(session, { shelf: { kind: 'office_shelf' }, folderId: 'f' })
    expect(restoreDocumentFromBin).toHaveBeenCalledWith(session, 'd1')
    expect(vi.mocked(updateBinEntryRun).mock.calls[0][3]).toMatchObject({
      doneIds: ['f', 'holder'],
      refusals: [
        { folderId: 'taken', reason: 'name_taken' },
        { folderId: 'locked', reason: 'forbidden' },
      ],
    })
  })
})

describe('a slice that runs again after it was interrupted', () => {
  const LATEST: Record<string, object> = {
    restored: { status: 'restored', payload: {} },
    purged: { status: 'purged', payload: { purged: {} } },
    handed: { status: 'pending', payload: { purged: {} } },
  }

  beforeEach(() => {
    vi.mocked(findLatestBinEntry).mockImplementation(async (_db, _org, folderId) => (LATEST[folderId] as never) ?? null)
    vi.mocked(purgeFolderFromBinNow).mockRejectedValue(new NotFoundError())
    vi.mocked(restoreFolderFromBin).mockRejectedValue(new NotFoundError())
  })

  it('counts what the first attempt already purged', async () => {
    vi.mocked(findBinEntryRun).mockResolvedValue(runRow({ entryIds: ['purged', 'handed', 'restored'] }))
    await runPurgeBinEntriesSlice(session, payload)
    expect(vi.mocked(updateBinEntryRun).mock.calls[0][3]).toMatchObject({
      doneIds: ['purged', 'handed'],
      refusals: [{ folderId: 'restored', reason: 'gone' }],
    })
  })

  it('counts what the first attempt already restored', async () => {
    vi.mocked(findBinEntryRun).mockResolvedValue(runRow({ kind: 'restore', entryIds: ['restored', 'purged'] }))
    await runRestoreBinEntriesSlice(session, payload)
    expect(vi.mocked(updateBinEntryRun).mock.calls[0][3]).toMatchObject({
      doneIds: ['restored'],
      refusals: [{ folderId: 'purged', reason: 'gone' }],
    })
  })
})
