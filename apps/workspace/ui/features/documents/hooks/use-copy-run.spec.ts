import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { DocumentCopyRunView } from '@/lib/projects/document-copy-runs/types'
import type { FileItem, FolderItem } from '../file-types'
import type { AskNameConflicts } from './use-name-conflict-prompt'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 'toast'), dismiss: vi.fn() } }))
vi.mock('@/lib/projects/document-copy-runs/client', () => ({
  startDocumentCopyRun: vi.fn(),
  fetchDocumentCopyRun: vi.fn(),
  resolveDocumentCopyRun: vi.fn(),
  undoDocumentCopyRun: vi.fn(),
}))

import { toast } from 'sonner'
import {
  fetchDocumentCopyRun,
  resolveDocumentCopyRun,
  startDocumentCopyRun,
  undoDocumentCopyRun,
} from '@/lib/projects/document-copy-runs/client'
import { takeLastUndo } from '../lib/last-undo'
import { followCopyRun, useCopyRun } from './use-copy-run'

const file = (id: string, folderId: string | null): FileItem => ({
  id,
  filename: `${id}.pdf`,
  displayName: null,
  fileSize: 1,
  contentType: 'application/pdf',
  status: 'ready',
  folderId,
  createdAt: '2026-01-01T00:00:00Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
})

const FOLDERS: FolderItem[] = [{ id: 'site', parentId: null, name: 'Baustelle', path: 'Baustelle' }]

const run = (patch: Partial<DocumentCopyRunView>): DocumentCopyRunView => ({
  id: 'run_1',
  status: 'copied',
  folderId: 'site',
  total: 0,
  copied: [],
  refused: [],
  conflicts: [],
  skipped: [],
  removed: [],
  removeFailed: [],
  ...patch,
})

const conflict = {
  reason: 'name_conflict' as const,
  name: 'a.pdf',
  folderId: 'site',
  existingDocumentId: 'held',
  existingName: 'a.pdf',
  suggestedName: 'a 2.pdf',
}

function harness(ask?: AskNameConflicts) {
  const onSettled = vi.fn()
  const hook = renderHook(() => useCopyRun({ files: [file('a', null), file('b', null)], folders: FOLDERS, askConflicts: ask, onSettled }))
  return { hook, onSettled }
}

describe('followCopyRun', () => {
  it('reads the run until it stops working', async () => {
    vi.mocked(fetchDocumentCopyRun).mockResolvedValueOnce(run({ status: 'copying' })).mockResolvedValueOnce(run({ status: 'copied' }))
    const done = await followCopyRun(run({ status: 'copying' }), async () => undefined)
    expect(done.status).toBe('copied')
    expect(fetchDocumentCopyRun).toHaveBeenCalledTimes(2)
  })
})

describe('useCopyRun', () => {
  beforeEach(() => vi.clearAllMocks())

  it('starts one server run for the files, reports one toast with the count and „Rückgängig“, which deletes the copies', async () => {
    vi.mocked(startDocumentCopyRun).mockResolvedValue(
      run({ copied: [{ id: 'a', copyId: 'ca', filename: 'a.pdf' }, { id: 'b', copyId: 'cb', filename: 'b.pdf' }] })
    )
    vi.mocked(undoDocumentCopyRun).mockResolvedValue(run({ status: 'removed', removed: ['ca', 'cb'] }))
    const { hook, onSettled } = harness()
    let count = 0
    await act(async () => {
      count = await hook.result.current.copyItems(['a', 'b'], 'site')
    })
    expect(startDocumentCopyRun).toHaveBeenCalledWith(['a', 'b'], 'site')
    expect(count).toBe(2)
    expect(toast.success).toHaveBeenCalledTimes(1)
    const options = vi.mocked(toast.success).mock.calls[0]?.[1] as { action?: { onClick: () => void } }
    expect(options.action).toBeDefined()
    expect(onSettled).toHaveBeenCalled()

    await act(async () => {
      takeLastUndo()?.()
      await Promise.resolve()
    })
    expect(undoDocumentCopyRun).toHaveBeenCalledWith('run_1')
  })

  it('asks about the names the target holds and sends the answers to the run', async () => {
    vi.mocked(startDocumentCopyRun).mockResolvedValue(run({ conflicts: [{ documentId: 'a', conflict }] }))
    vi.mocked(resolveDocumentCopyRun).mockResolvedValue(run({ copied: [{ id: 'a', copyId: 'held', filename: 'a.pdf', replaced: true }] }))
    const ask = vi.fn<AskNameConflicts>(async () => new Map([['a', 'replace' as const]]))
    const { hook } = harness(ask)
    await act(async () => {
      await hook.result.current.copyItems(['a'], 'site')
    })
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ operation: 'copy', folderName: 'Baustelle' }))
    expect(resolveDocumentCopyRun).toHaveBeenCalledWith('run_1', [{ documentId: 'a', choice: 'replace' }])
    const options = vi.mocked(toast.success).mock.calls[0]?.[1] as { action?: unknown }
    expect(options.action).toBeUndefined()
  })

  it('says why files were refused, and reports a failed start', async () => {
    vi.mocked(startDocumentCopyRun).mockResolvedValueOnce(run({ refused: [{ id: 'a', reason: 'forbidden' }] }))
    const { hook } = harness()
    await act(async () => {
      await hook.result.current.copyItems(['a'], 'site')
    })
    expect(toast.dismiss).toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledTimes(1)

    vi.mocked(startDocumentCopyRun).mockRejectedValueOnce(new Error('down'))
    let count = -1
    await act(async () => {
      count = await hook.result.current.copyItems(['a'], 'site')
    })
    expect(count).toBe(0)
    expect(toast.error).toHaveBeenCalledTimes(2)
  })
})
