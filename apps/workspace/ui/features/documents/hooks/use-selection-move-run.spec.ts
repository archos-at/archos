import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { DocumentMoveRunView } from '@/lib/projects/document-move-runs/types'
import type { FileItem, FolderItem } from '../file-types'
import type { AskNameConflicts } from './use-name-conflict-prompt'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 'toast'), dismiss: vi.fn() } }))
vi.mock('@/lib/projects/document-move-runs/client', () => ({
  startDocumentMoveRun: vi.fn(),
  fetchDocumentMoveRun: vi.fn(),
  resolveDocumentMoveRun: vi.fn(),
  undoDocumentMoveRun: vi.fn(),
}))

import { toast } from 'sonner'
import {
  resolveDocumentMoveRun,
  startDocumentMoveRun,
  undoDocumentMoveRun,
} from '@/lib/projects/document-move-runs/client'
import { useSelectionMoveRun } from './use-selection-move-run'

const file = (id: string, folderId: string | null, filename = `${id}.pdf`): FileItem => ({
  id,
  filename,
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

const FOLDERS: FolderItem[] = [
  { id: 'plans', parentId: null, name: 'Pläne', path: 'Pläne' },
  { id: 'site', parentId: null, name: 'Baustelle', path: 'Baustelle' },
]

const run = (patch: Partial<DocumentMoveRunView>): DocumentMoveRunView => ({
  id: 'run_1',
  status: 'moved',
  folderId: 'site',
  total: 0,
  moved: [],
  refused: [],
  conflicts: [],
  skipped: [],
  returned: [],
  returnFailed: [],
  ...patch,
})

const conflict = (name: string) => ({
  reason: 'name_conflict' as const,
  name,
  folderId: 'site',
  existingDocumentId: 'held',
  existingName: name,
  suggestedName: name.replace('.pdf', ' 2.pdf'),
})

function harness(initial: FileItem[], ask?: AskNameConflicts) {
  let rows = initial
  const setFiles = vi.fn((action: FileItem[] | ((prev: FileItem[]) => FileItem[])) => {
    rows = typeof action === 'function' ? action(rows) : action
  })
  const moved = vi.fn((id: string, folderId: string | null) => {
    rows = rows.map((row) => (row.id === id ? { ...row, folderId } : row))
  })
  const onSettled = vi.fn()
  const hook = renderHook(() => useSelectionMoveRun({ files: rows, setFiles, folders: FOLDERS, moved, askConflicts: ask, onSettled }))
  const show = (next: FileItem[]) => {
    rows = next
    hook.rerender()
  }
  return { hook, rows: () => rows, moved, onSettled, show }
}

describe('useSelectionMoveRun', () => {
  beforeEach(() => vi.clearAllMocks())

  it('moves files and folders in one server run, says so once, and one „Rückgängig“ moves everything back', async () => {
    vi.mocked(startDocumentMoveRun).mockResolvedValue(
      run({ moved: [{ kind: 'folder', id: 'plans' }, { kind: 'document', id: 'a' }] })
    )
    const { hook, rows, onSettled } = harness([file('a', null), file('b', 'site')])

    await act(async () => {
      await hook.result.current.moveItems(['folder:plans', 'document:a', 'document:b'], 'site', 'Baustelle')
    })

    expect(startDocumentMoveRun).toHaveBeenCalledWith(
      [
        { kind: 'folder', id: 'plans' },
        { kind: 'document', id: 'a' },
      ],
      'site'
    )
    expect(rows().find((row) => row.id === 'a')?.folderId).toBe('site')
    expect(onSettled).toHaveBeenCalled()
    const [message, options] = vi.mocked(toast.success).mock.calls[0]
    expect(message).toContain('2 items moved to “Baustelle”')
    const action = (options as { action: { label: string; onClick: () => void } }).action
    expect(action.label).toBe('Undo')

    vi.mocked(undoDocumentMoveRun).mockResolvedValue(
      run({ status: 'returned', returned: [{ kind: 'folder', id: 'plans' }, { kind: 'document', id: 'a' }] })
    )
    await act(async () => {
      action.onClick()
      await vi.waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2))
    })
    expect(undoDocumentMoveRun).toHaveBeenCalledWith('run_1')
    expect(String(vi.mocked(toast.success).mock.calls[1][0])).toContain('2 items are back where they were')
  })

  it('asks once about every held name, sends the answers to the run, and keeps the dialog’s three choices', async () => {
    vi.mocked(startDocumentMoveRun).mockResolvedValue(
      run({
        conflicts: [
          { documentId: 'a', conflict: conflict('a.pdf') },
          { documentId: 'b', conflict: conflict('b.pdf') },
          { documentId: 'c', conflict: conflict('c.pdf') },
        ],
      })
    )
    vi.mocked(resolveDocumentMoveRun).mockResolvedValue(
      run({
        moved: [
          { kind: 'document', id: 'a', filename: 'a 2.pdf' },
          { kind: 'document', id: 'b', replacedInto: 'held' },
        ],
        skipped: ['c'],
      })
    )
    const ask = vi.fn<AskNameConflicts>(
      async () =>
        new Map([
          ['a', 'keep_both' as const],
          ['b', 'replace' as const],
          ['c', 'skip' as const],
        ])
    )
    const { hook, rows } = harness([file('a', 'plans'), file('b', 'plans'), file('c', 'plans')], ask)

    await act(async () => {
      await hook.result.current.moveItems(['document:a', 'document:b', 'document:c'], 'site', 'Baustelle')
    })

    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0]?.[0].rows.map((row) => row.path)).toEqual(['Pläne/a.pdf', 'Pläne/b.pdf', 'Pläne/c.pdf'])
    expect(resolveDocumentMoveRun).toHaveBeenCalledWith('run_1', [
      { documentId: 'a', choice: 'keep_both' },
      { documentId: 'b', choice: 'replace' },
      { documentId: 'c', choice: 'skip' },
    ])
    expect(rows().map((row) => [row.id, row.folderId, row.filename])).toEqual([
      ['a', 'site', 'a 2.pdf'],
      ['c', 'plans', 'c.pdf'],
    ])
  })

  it('says why a folder stayed: not into itself, and not where its name is taken', async () => {
    vi.mocked(startDocumentMoveRun).mockResolvedValue(
      run({
        refused: [
          { kind: 'folder', id: 'site', reason: 'into_itself' },
          { kind: 'folder', id: 'plans', reason: 'name_taken' },
        ],
      })
    )
    const { hook } = harness([])
    await act(async () => {
      await hook.result.current.moveItems(['folder:site', 'folder:plans'], 'x', 'X')
    })
    const errors = vi.mocked(toast.error).mock.calls.map(([message]) => String(message))
    expect(errors).toEqual([
      expect.stringContaining('cannot be moved into itself'),
      expect.stringContaining('1 folder stays where it was'),
    ])
  })

  it('moves a file to the top level that was cut in a folder no longer on screen', async () => {
    vi.mocked(startDocumentMoveRun).mockResolvedValue(run({ folderId: null, moved: [{ kind: 'document', id: 'a' }] }))
    const { hook, show } = harness([file('a', 'plans')])
    show([file('b', null)])
    await act(async () => {
      await hook.result.current.moveItems(['document:a', 'document:b'], null)
    })
    expect(startDocumentMoveRun).toHaveBeenCalledWith([{ kind: 'document', id: 'a' }], null)
    expect(toast.success).toHaveBeenCalled()
  })

  it('puts a file back into the folder it was cut in, and leaves one it never saw alone', async () => {
    vi.mocked(startDocumentMoveRun).mockRejectedValue(new Error('offline'))
    const { hook, moved, show } = harness([file('a', 'plans')])
    show([])
    await act(async () => {
      await hook.result.current.moveItems(['document:a', 'document:unseen'], 'site')
    })
    expect(moved.mock.calls).toEqual([
      ['a', 'site'],
      ['a', 'plans'],
    ])
  })

  it('puts every file back when the run cannot start, and sends nothing for what is already there', async () => {
    vi.mocked(startDocumentMoveRun).mockRejectedValue(new Error('offline'))
    const { hook, rows } = harness([file('a', 'plans'), file('b', 'site')])
    await act(async () => {
      await hook.result.current.moveItems(['document:a', 'document:b'], 'site')
    })
    expect(startDocumentMoveRun).toHaveBeenCalledWith([{ kind: 'document', id: 'a' }], 'site')
    expect(rows().map((row) => row.folderId)).toEqual(['plans', 'site'])
    expect(toast.error).toHaveBeenCalled()
  })
})
