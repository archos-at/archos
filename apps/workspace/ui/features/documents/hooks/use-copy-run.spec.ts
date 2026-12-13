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
import { copyRefusalCopy, followCopyRun, useCopyRun } from './use-copy-run'

const file = (id: string, folderId: string | null): FileItem => ({
  id,
  filename: `${id}.pdf`,
  displayName: null,
  fileSize: 1,
  contentType: 'application/pdf',
  status: 'completed',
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
  target: { scope: 'project', projectId: '3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7' },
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
      count = await hook.result.current.copyItems(['document:a', 'document:b'], 'site')
    })
    expect(startDocumentCopyRun).toHaveBeenCalledWith({ documentIds: ['a', 'b'], folderIds: [] }, 'site', undefined)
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

  it('copies to another shelf, names the target in the toast, opens its folder and offers undo', async () => {
    const target = { scope: 'project' as const, projectId: 'b1c2d3e4-f5a6-4b7c-8d9e-0f1a2b3c4d5e' }
    vi.mocked(startDocumentCopyRun).mockResolvedValue(
      run({ target, folderId: 'plans', copied: [{ id: 'a', copyId: 'ca', filename: 'a.pdf' }, { id: 'b', copyId: 'cb', filename: 'b.pdf' }] })
    )
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    const { hook } = harness()
    await act(async () => {
      await hook.result.current.copyItems(['document:a', 'document:b'], 'plans', 'Projekt X / Pläne', { target, shelfName: 'Projekt X' })
    })
    expect(startDocumentCopyRun).toHaveBeenCalledWith({ documentIds: ['a', 'b'], folderIds: [] }, 'plans', target)
    const [message, options] = vi.mocked(toast.success).mock.calls[0] as [string, { action?: unknown; cancel?: { label: string; onClick: () => void } }]
    expect(message).toBe('2 files copied to “Projekt X / Pläne”.')
    expect(options.action).toBeDefined()
    expect(options.cancel?.label).toBe('Open')
    options.cancel?.onClick()
    expect(assign).toHaveBeenCalledWith(`/app/projects/${target.projectId}/files?folder=plans`)
    vi.unstubAllGlobals()
  })

  it('says a licensed standard stays where it is', () => {
    const t = (key: string, values?: { count?: number }) => `${key}:${values?.count ?? ''}`
    expect(copyRefusalCopy([{ id: 'a', reason: 'licensed' }], t as Parameters<typeof copyRefusalCopy>[1])).toEqual(['copyRun.refusedLicensed:1'])
  })

  it('says a document whose stored file is missing has to be uploaded again', () => {
    const t = (key: string, values?: { count?: number }) => `${key}:${values?.count ?? ''}`
    const refused = [
      { id: 'a', reason: 'file_missing' as const },
      { id: 'b', reason: 'file_missing' as const },
    ]
    expect(copyRefusalCopy(refused, t as Parameters<typeof copyRefusalCopy>[1])).toEqual(['copyRun.refusedFileMissing:2'])
  })

  it('asks about the names the target holds and sends the answers to the run', async () => {
    vi.mocked(startDocumentCopyRun).mockResolvedValue(run({ conflicts: [{ documentId: 'a', conflict }] }))
    vi.mocked(resolveDocumentCopyRun).mockResolvedValue(run({ copied: [{ id: 'a', copyId: 'held', filename: 'a.pdf', replaced: true }] }))
    const ask = vi.fn<AskNameConflicts>(async () => new Map([['a', 'replace' as const]]))
    const { hook } = harness(ask)
    await act(async () => {
      await hook.result.current.copyItems(['document:a'], 'site')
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
      await hook.result.current.copyItems(['document:a'], 'site')
    })
    expect(toast.dismiss).toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledTimes(1)

    vi.mocked(startDocumentCopyRun).mockRejectedValueOnce(new Error('down'))
    let count = -1
    await act(async () => {
      count = await hook.result.current.copyItems(['document:a'], 'site')
    })
    expect(count).toBe(0)
    expect(toast.error).toHaveBeenCalledTimes(2)
  })

  it('copies a folder with what is in it, names the folder in the toast, and undo removes the copied folders and files', async () => {
    vi.mocked(startDocumentCopyRun).mockResolvedValue(
      run({
        copied: [
          { kind: 'folder', id: 'site', copyId: 'site-copy', filename: 'Baustelle (Kopie)' },
          { id: 'a', copyId: 'ca', filename: 'a.pdf' },
        ],
      })
    )
    vi.mocked(undoDocumentCopyRun).mockResolvedValue(run({ status: 'removed', removed: ['ca', 'site-copy'] }))
    const { hook } = harness()
    let count = 0
    await act(async () => {
      count = await hook.result.current.copyItems(['folder:site'], null)
    })
    expect(startDocumentCopyRun).toHaveBeenCalledWith({ documentIds: [], folderIds: ['site'] }, null, undefined)
    expect(count).toBe(2)
    expect(toast.loading).toHaveBeenCalledWith('Copying 1 item …')
    expect(vi.mocked(toast.success).mock.calls[0]?.[0]).toBe('2 folders and files copied to “All Files”.')
    await act(async () => {
      takeLastUndo()?.()
      await Promise.resolve()
    })
    expect(undoDocumentCopyRun).toHaveBeenCalledWith('run_1')
  })

  it('says a folder cannot go into itself, that unreadable subfolders were left out, and that too much was asked at once', async () => {
    vi.mocked(startDocumentCopyRun).mockResolvedValueOnce(
      run({
        refused: [
          { kind: 'folder', id: 'site', reason: 'into_itself' },
          { kind: 'folder', id: 'secret', reason: 'unreadable' },
        ],
      })
    )
    const { hook } = harness()
    await act(async () => {
      await hook.result.current.copyItems(['folder:site'], 'site')
    })
    const errors = vi.mocked(toast.error).mock.calls.map(([message]) => message)
    expect(errors).toEqual([
      '1 folder was not copied: a folder cannot be copied into itself.',
      '1 subfolder was left out: you may not read it.',
    ])
    expect(errors.join(' ')).not.toContain('secret')

    vi.mocked(startDocumentCopyRun).mockResolvedValueOnce(run({ refused: [{ kind: 'folder', id: 'site', reason: 'too_many' }] }))
    await act(async () => {
      await hook.result.current.copyItems(['folder:site'], null)
    })
    expect(vi.mocked(toast.error).mock.calls.at(-1)?.[0]).toContain('more than 1,000')
  })

  it('asks about a folder name the target holds with the folder’s own name, and never offers to replace a folder', async () => {
    const folderConflict = { ...conflict, name: 'Baustelle', existingDocumentId: 'other', existingName: 'Baustelle', suggestedName: 'Baustelle 2', choices: ['keep_both', 'skip'] as const }
    vi.mocked(startDocumentCopyRun).mockResolvedValue(run({ conflicts: [{ documentId: 'site', conflict: folderConflict }] }))
    vi.mocked(resolveDocumentCopyRun).mockResolvedValue(run({ copied: [{ kind: 'folder', id: 'site', copyId: 'c', filename: 'Baustelle 2' }] }))
    const ask = vi.fn<AskNameConflicts>(async () => new Map([['site', 'keep_both' as const]]))
    const { hook } = harness(ask)
    await act(async () => {
      await hook.result.current.copyItems(['folder:site'], 'plans')
    })
    const rows = ask.mock.calls[0]?.[0].rows ?? []
    expect(rows[0]).toMatchObject({ key: 'site', name: 'Baustelle', choices: ['keep_both', 'skip'] })
    expect(resolveDocumentCopyRun).toHaveBeenCalledWith('run_1', [{ documentId: 'site', choice: 'keep_both' }])
  })
})
