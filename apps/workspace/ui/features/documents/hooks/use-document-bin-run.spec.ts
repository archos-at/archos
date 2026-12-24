import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { DocumentBinRunView } from '@/lib/projects/document-bin-runs/types'
import type { FileItem } from '../file-types'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 'toast'), dismiss: vi.fn() } }))
vi.mock('@/lib/projects/document-bin-runs/client', () => ({
  startDocumentBinRun: vi.fn(),
  fetchDocumentBinRun: vi.fn(),
  restoreDocumentBinRun: vi.fn(),
}))

import { toast } from 'sonner'
import { fetchDocumentBinRun, restoreDocumentBinRun, startDocumentBinRun } from '@/lib/projects/document-bin-runs/client'
import { followBinRun, useDocumentBinRun } from './use-document-bin-run'

const file = (id: string): FileItem => ({
  id,
  filename: `${id}.pdf`,
  displayName: null,
  fileSize: 1,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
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

const view = (patch: Partial<DocumentBinRunView>): DocumentBinRunView => ({
  id: 'run_1',
  status: 'binned',
  total: 0,
  done: 0,
  binned: [],
  refused: [],
  restored: [],
  restoreFailed: [],
  folders: { binned: [], refused: [], restored: [], restoreFailed: [] },
  restorableUntil: '2026-12-16T09:00:00.000Z',
  subpages: 0,
  ...patch,
})

function harness(initial: FileItem[]) {
  let rows = initial
  const setFiles = vi.fn((action: FileItem[] | ((prev: FileItem[]) => FileItem[])) => {
    rows = typeof action === 'function' ? action(rows) : action
  })
  const onSettled = vi.fn()
  const hideFolders = vi.fn()
  const hook = renderHook(() => useDocumentBinRun(rows, setFiles, onSettled, hideFolders))
  return { hook, rows: () => rows.map((row) => row.id), onSettled, hideFolders }
}

describe('useDocumentBinRun', () => {
  beforeEach(() => vi.clearAllMocks())

  it('takes the files out of the listing at once and offers one undo for all of them', async () => {
    let finish: (run: DocumentBinRunView) => void = () => undefined
    vi.mocked(startDocumentBinRun).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const { hook, rows, onSettled } = harness([file('a'), file('b'), file('c')])

    let running: Promise<void> = Promise.resolve()
    act(() => {
      running = hook.result.current.binMany(['document:a', 'document:b'])
    })
    expect(rows()).toEqual(['c'])
    expect(hook.result.current.isWorking()).toBe(true)

    await act(async () => {
      finish(view({ total: 2, done: 2, binned: ['a', 'b'] }))
      await running
    })
    expect(rows()).toEqual(['c'])
    expect(onSettled).toHaveBeenCalled()
    const [message, options] = vi.mocked(toast.success).mock.calls[0]
    expect(message).toContain('2 files are in the bin')
    const action = (options as { action: { label: string; onClick: () => void } }).action
    expect(action.label).toBe('Undo')

    vi.mocked(restoreDocumentBinRun).mockResolvedValue(view({ status: 'restored', binned: ['a', 'b'], restored: ['a', 'b'] }))
    await act(async () => {
      action.onClick()
      await vi.waitFor(() => expect(rows()).toEqual(['c', 'a', 'b']))
    })
    expect(restoreDocumentBinRun).toHaveBeenCalledWith('run_1')
    expect(vi.mocked(toast.success).mock.calls[1][0]).toContain('2 files restored')
  })

  it('says how many pages went along with the pages they lie in', async () => {
    vi.mocked(startDocumentBinRun).mockResolvedValueOnce(view({ total: 1, done: 1, binned: ['a'], subpages: 2 })).mockResolvedValueOnce(view({ total: 1, done: 1, binned: ['b'] }))
    const { hook } = harness([file('a'), file('b')])
    await act(() => hook.result.current.binMany(['document:a']))
    await act(() => hook.result.current.binMany(['document:b']))
    const below = vi.mocked(toast.success).mock.calls.map(([, options]) => (options as { description?: string }).description)
    expect(below).toEqual(['2 subpages went along.', undefined])
  })

  it('puts back and reports the files the reader may not delete', async () => {
    vi.mocked(startDocumentBinRun).mockResolvedValue(
      view({ total: 3, done: 3, binned: ['a'], refused: [{ documentId: 'b', reason: 'forbidden' }, { documentId: 'c', reason: 'failed' }] })
    )
    const { hook, rows } = harness([file('a'), file('b'), file('c')])
    await act(() => hook.result.current.binMany(['document:a', 'document:b', 'document:c']))
    expect(rows().sort()).toEqual(['b', 'c'])
    const errors = vi.mocked(toast.error).mock.calls.map(([message]) => String(message))
    expect(errors).toEqual([expect.stringContaining('You may not delete 1 file'), expect.stringContaining('1 file could not be deleted')])
  })

  it('offers the undo for a delete from Meine Ablage, which now has a bin too', async () => {
    vi.mocked(startDocumentBinRun).mockResolvedValue(view({ total: 1, done: 1, binned: ['a'] }))
    const { hook } = harness([file('a')])
    await act(() => hook.result.current.binMany(['document:a']))
    const [message, options] = vi.mocked(toast.success).mock.calls[0]
    expect(message).not.toContain('deleted for good')
    expect(options).toHaveProperty('action')
  })

  it('sends the selected folders with the files to one run, hides them at once, and counts them as items', async () => {
    vi.mocked(startDocumentBinRun).mockResolvedValue(
      view({ total: 2, done: 2, binned: ['a'], folders: { binned: ['f'], refused: [], restored: [], restoreFailed: [] } })
    )
    const { hook, rows, hideFolders } = harness([file('a'), file('b')])
    await act(() => hook.result.current.binMany(['folder:f', 'document:a']))
    expect(startDocumentBinRun).toHaveBeenCalledWith(['a'], ['f'])
    expect(hideFolders).toHaveBeenCalledWith(['f'])
    expect(rows()).toEqual(['b'])
    expect(String(vi.mocked(toast.success).mock.calls[0][0])).toContain('2 items are in the bin')
  })

  it('brings every file back when the run cannot start', async () => {
    vi.mocked(startDocumentBinRun).mockRejectedValue(new Error('offline'))
    const { hook, rows } = harness([file('a'), file('b')])
    await act(() => hook.result.current.binMany(['document:a', 'document:b']))
    expect(rows().sort()).toEqual(['a', 'b'])
    expect(toast.error).toHaveBeenCalled()
  })
})

describe('followBinRun', () => {
  it('reads the run until it stops working, riding out a failed read', async () => {
    vi.mocked(fetchDocumentBinRun)
      .mockRejectedValueOnce(new Error('blip'))
      .mockResolvedValueOnce(view({ status: 'binning', done: 1 }))
      .mockResolvedValueOnce(view({ status: 'binned', done: 2 }))
    const wait = vi.fn(async () => undefined)
    const done = await followBinRun(view({ status: 'binning' }), wait)
    expect(done.status).toBe('binned')
    expect(fetchDocumentBinRun).toHaveBeenCalledTimes(3)
  })
})
