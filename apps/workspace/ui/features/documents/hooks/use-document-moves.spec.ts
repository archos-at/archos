import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { FileItem, FolderItem } from '../file-types'
import { useDocumentMoves } from './use-document-moves'
import type { AskNameConflicts, ConflictQuestion } from './use-name-conflict-prompt'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
import { toast } from 'sonner'

const file = (id: string, folderId: string | null): FileItem => ({
  id,
  filename: `${id}.jpg`,
  displayName: null,
  fileSize: 1,
  contentType: 'image/jpeg',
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

function harness(initial: FileItem[], ask?: AskNameConflicts, folders: FolderItem[] = []) {
  let rows = initial
  const setFiles = vi.fn((action: FileItem[] | ((prev: FileItem[]) => FileItem[])) => {
    rows = typeof action === 'function' ? action(rows) : action
  })
  const hook = renderHook(() => useDocumentMoves(rows, setFiles, folders, ask))
  return { hook, rows: () => rows }
}

const held = (name: string) =>
  new Response(
    JSON.stringify({
      code: 'CONFLICT',
      details: {
        reason: 'name_conflict',
        name,
        folderId: 'site',
        existingDocumentId: 'held',
        existingName: name,
        suggestedName: name.replace('.jpg', ' 2.jpg'),
      },
    }),
    { status: 409 }
  )

const sentBody = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body)) as Record<string, unknown>

describe('useDocumentMoves — a name the target folder already holds', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset()
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('asks about a dragged document, then moves it under the answer, keeping both', async () => {
    fetchMock.mockResolvedValueOnce(held('a.jpg')).mockResolvedValueOnce(new Response('{}', { status: 200 }))
    const ask = vi.fn(async (question: ConflictQuestion) => new Map(question.rows.map((row) => [row.key, 'keep_both' as const])))
    const { hook, rows } = harness([file('a', 'old')], ask)

    await act(async () => hook.result.current.dropInFolder('a', 'site'))

    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({ operation: 'move', rows: [expect.objectContaining({ key: 'a', keepBothAs: 'a 2.jpg' })] })
    )
    expect(fetchMock.mock.calls.map(sentBody)).toEqual([{ folderId: 'site' }, { folderId: 'site', onConflict: 'keep_both' }])
    expect(rows()[0]).toMatchObject({ folderId: 'site', filename: 'a 2.jpg' })
  })

  it('shows a kept-both document under its new name, not a stale label', async () => {
    fetchMock
      .mockResolvedValueOnce(held('a.jpg'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ filename: 'a 3.jpg' }), { status: 200 }))
    const ask = vi.fn<AskNameConflicts>(async () => new Map([['a', 'keep_both' as const]]))
    const { hook, rows } = harness([{ ...file('a', 'old'), displayName: 'Ansicht.jpg' }], ask)

    await act(async () => hook.result.current.dropInFolder('a', 'site'))

    expect(rows()[0]).toMatchObject({ folderId: 'site', filename: 'a 3.jpg', displayName: null })
  })

  it('asks again without „Replace" when the shelf cannot replace on a move, and sends the second answer', async () => {
    const unavailable = new Response(
      JSON.stringify({ code: 'CONFLICT', details: { reason: 'replace_unavailable', documentId: 'a', choices: ['keep_both', 'skip'] } }),
      { status: 409 }
    )
    fetchMock
      .mockResolvedValueOnce(held('a.jpg'))
      .mockResolvedValueOnce(unavailable)
      .mockResolvedValueOnce(new Response('{}', { status: 200 }))
    const ask = vi
      .fn<AskNameConflicts>()
      .mockResolvedValueOnce(new Map([['a', 'replace' as const]]))
      .mockResolvedValueOnce(new Map([['a', 'keep_both' as const]]))
    const { hook, rows } = harness([file('a', 'old')], ask)

    await act(async () => hook.result.current.dropInFolder('a', 'site'))

    expect(ask.mock.calls[1]?.[0].rows[0]?.choices).toEqual(['keep_both', 'skip'])
    expect(fetchMock.mock.calls.map(sentBody)).toEqual([
      { folderId: 'site' },
      { folderId: 'site', onConflict: 'replace' },
      { folderId: 'site', onConflict: 'keep_both' },
    ])
    expect(rows()[0]).toMatchObject({ folderId: 'site', filename: 'a 2.jpg' })
  })

  it('leaves the document where it was when the reader skips or closes the question', async () => {
    fetchMock.mockResolvedValue(held('a.jpg'))
    const { hook, rows } = harness([file('a', 'old')], vi.fn(async () => null))

    await act(async () => hook.result.current.dropInFolder('a', 'site'))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(rows()[0].folderId).toBe('old')
    expect(toast.error).not.toHaveBeenCalled()
  })
})

describe('useDocumentMoves.dropInFolder', () => {
  const fetchMock = vi.fn()
  const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset()
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('moves at once, and the toast offers it back: one click puts it where it was, with no undo of its own', async () => {
    fetchMock.mockResolvedValue(answer(200))
    const { hook, rows } = harness([file('a', 'old')])

    await act(async () => hook.result.current.dropInFolder('a', 'site'))
    expect(rows()[0].folderId).toBe('site')
    const [, options] = vi.mocked(toast.success).mock.lastCall as unknown as [string, { action: { onClick: () => void } }]

    await act(async () => {
      options.action.onClick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/documents/a/folder',
      expect.objectContaining({ body: JSON.stringify({ folderId: 'old', expectedFolderId: 'site' }) })
    )
    expect(rows()[0].folderId).toBe('old')
    expect(vi.mocked(toast.success).mock.lastCall).toHaveLength(1)
  })

  it('leaves the file where a colleague has moved it since, and says so instead of pulling it back', async () => {
    fetchMock.mockResolvedValueOnce(answer(200)).mockResolvedValueOnce(answer(409, { details: { reason: 'moved_since' } }))
    const { hook } = harness([file('a', 'old')])
    await act(async () => hook.result.current.dropInFolder('a', 'site'))
    const [, options] = vi.mocked(toast.success).mock.lastCall as unknown as [string, { action: { onClick: () => void } }]
    await act(async () => {
      options.action.onClick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/moved to another folder in the meantime/))
    expect(toast.success).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a folder only readable', answer(403, { code: 'FORBIDDEN' }), /may only read/],
    ['an IFC model bound for a restricted folder', answer(409, { details: { code: 'IFC_IN_RESTRICTED_FOLDER' } }), /IFC/],
    ['a folder deleted meanwhile', answer(404, { details: { reason: 'folder_deleted' } }), /no longer exists/],
    ['a name held by a document the person may not see', answer(409, { details: { reason: 'name_taken' } }), /“Site” already has a document named “a\.jpg”/],
    ['a legal hold on it', answer(409, { details: { reason: 'legal_hold' } }), /“a\.jpg” is under a legal hold/],
    ['a failure that states nothing', answer(500), /try again/],
  ])('puts it back and says why for %s', async (_case, response, message) => {
    fetchMock.mockResolvedValue(response)
    const { hook, rows } = harness([file('a', 'old')], undefined, [{ id: 'site', name: 'Site', parentId: null, path: 'Site' }])

    await act(async () => hook.result.current.dropInFolder('a', 'site'))

    expect(rows()[0].folderId).toBe('old')
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(message))
  })

  it('moves a document carried into a folder that opened under the drag, though the level on screen no longer lists it', async () => {
    fetchMock.mockResolvedValue(answer(200))
    let rows = [file('a', null), file('b', null)]
    const setFiles = vi.fn((action: FileItem[] | ((prev: FileItem[]) => FileItem[])) => {
      rows = typeof action === 'function' ? action(rows) : action
    })
    const hook = renderHook(({ list }) => useDocumentMoves(list, setFiles, []), { initialProps: { list: rows } })
    hook.rerender({ list: [file('c', 'site')] })

    await act(async () => hook.result.current.dropInFolder('a', 'site'))

    expect(fetchMock).toHaveBeenCalledWith('/api/documents/a/folder', expect.anything())
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('a.jpg'), expect.anything())
    expect(rows.find((row) => row.id === 'a')?.folderId).toBe('site')
  })
})
