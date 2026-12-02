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

  it('names each document of one name by its folder, so two of them can be told apart and copied', async () => {
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) =>
      JSON.parse(String(init.body)).onConflict ? new Response('{}', { status: 200 }) : held('a.jpg')
    )
    const ask = vi.fn<AskNameConflicts>(async () => null)
    const folders: FolderItem[] = [
      { id: 'f-plaene', parentId: null, name: 'Pläne', path: 'Pläne' },
      { id: 'f-bestand', parentId: 'f-plaene', name: 'Bestand', path: 'Pläne/Bestand' },
      { id: 'f-entwurf', parentId: 'f-plaene', name: 'Entwurf', path: 'Pläne/Entwurf' },
    ]
    const { hook } = harness([{ ...file('a', 'f-bestand') }, { ...file('b', 'f-entwurf'), filename: 'a.jpg' }], ask, folders)

    await act(async () => {
      await hook.result.current.moveMany(['a', 'b'], 'site', 'Baustelle')
    })

    expect(ask.mock.calls[0]?.[0].rows.map((row) => row.path).sort()).toEqual(['Pläne/Bestand/a.jpg', 'Pläne/Entwurf/a.jpg'])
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

  it('asks a bulk move again for the documents the shelf cannot replace', async () => {
    let round = 0
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { onConflict?: string }
      if (!body.onConflict) return held('a.jpg')
      round += 1
      return body.onConflict === 'replace'
        ? new Response(JSON.stringify({ details: { reason: 'replace_unavailable', documentId: 'a', choices: ['keep_both', 'skip'] } }), { status: 409 })
        : new Response('{}', { status: 200 })
    })
    const ask = vi
      .fn<AskNameConflicts>()
      .mockResolvedValueOnce(new Map([['a', 'replace' as const]]))
      .mockResolvedValueOnce(new Map([['a', 'keep_both' as const]]))
    const { hook } = harness([file('a', null)], ask)

    let moved = 0
    await act(async () => {
      moved = await hook.result.current.moveMany(['a'], 'site', 'Baustelle')
    })

    expect(round).toBe(2)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(ask.mock.calls[1]?.[0].rows[0]?.choices).toEqual(['keep_both', 'skip'])
    expect(moved).toBe(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('leaves the document where it was when the reader skips or closes the question', async () => {
    fetchMock.mockResolvedValue(held('a.jpg'))
    const { hook, rows } = harness([file('a', 'old')], vi.fn(async () => null))

    await act(async () => hook.result.current.dropInFolder('a', 'site'))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(rows()[0].folderId).toBe('old')
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('asks once for every held name of a bulk move, and sends each answer, replacing removes the moved row', async () => {
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { onConflict?: string }
      if (url.includes('/c/') || body.onConflict) return new Response('{}', { status: 200 })
      return held(url.includes('/a/') ? 'a.jpg' : 'b.jpg')
    })
    const ask = vi.fn<AskNameConflicts>(async () => new Map([['a', 'replace' as const], ['b', 'skip' as const]]))
    const { hook, rows } = harness([file('a', null), file('b', null), file('c', null)], ask)

    let moved = 0
    await act(async () => {
      moved = await hook.result.current.moveMany(['a', 'b', 'c'], 'site', 'Baustelle')
    })

    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask.mock.calls[0]?.[0].rows.map((row) => row.key).sort()).toEqual(['a', 'b'])
    expect(moved).toBe(2)
    expect(rows().map((row) => [row.id, row.folderId])).toEqual([
      ['b', null],
      ['c', 'site'],
    ])
    expect(toast.error).not.toHaveBeenCalled()
  })
})

describe('useDocumentMoves.moveMany', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset()
    vi.mocked(toast.success).mockReset()
    vi.mocked(toast.error).mockReset()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('moves every picked document and says so once', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 })
    const { hook, rows } = harness([file('a', null), file('b', null), file('c', null)])

    let moved = 0
    await act(async () => {
      moved = await hook.result.current.moveMany(['a', 'b'], 'site', 'Baustelle')
    })

    expect(moved).toBe(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/documents/a/folder',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ folderId: 'site' }) })
    )
    expect(rows().map((row) => [row.id, row.folderId])).toEqual([
      ['a', 'site'],
      ['b', 'site'],
      ['c', null],
    ])
    expect(toast.success).toHaveBeenCalledTimes(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('offers the whole move back: one click returns each file to the folder it came from', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 })
    const { hook, rows } = harness([file('a', 'old'), file('b', null)])

    await act(async () => {
      await hook.result.current.moveMany(['a', 'b'], 'site', 'Baustelle')
    })
    hook.rerender()
    const [, options] = vi.mocked(toast.success).mock.lastCall as unknown as [string, { action: { onClick: () => void } }]

    await act(async () => {
      options.action.onClick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(rows().map((row) => [row.id, row.folderId])).toEqual([
      ['a', 'old'],
      ['b', null],
    ])
    expect(vi.mocked(toast.success).mock.lastCall?.[1]).toBeUndefined()
  })

  it('moves files the level no longer lists, as after a held drag opened another folder', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 })
    const setFiles = vi.fn()
    const { result, rerender } = renderHook(({ rows }) => useDocumentMoves(rows, setFiles, []), {
      initialProps: { rows: [file('a', null), file('b', null)] },
    })
    rerender({ rows: [] })

    let moved = 0
    await act(async () => {
      moved = await result.current.moveMany(['a', 'b'], 'site', 'Baustelle')
    })
    expect(moved).toBe(2)
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/documents/a/folder', '/api/documents/b/folder'])
  })

  it('says why the ones that failed failed, when they share a reason', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/b/') || url.includes('/c/')
        ? new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 })
        : { ok: true, status: 200 }
    )
    const { hook } = harness([file('a', null), file('b', null), file('c', null)])

    await act(async () => {
      await hook.result.current.moveMany(['a', 'b', 'c'], 'site', 'Baustelle')
    })
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^2 files could not be moved: you may only read/))
  })

  it('puts back the ones that failed, and reports them separately', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url.includes('/b/') ? { ok: false, status: 500 } : { ok: true, status: 200 }
    )
    const { hook, rows } = harness([file('a', null), file('b', 'old')])

    let moved = 0
    await act(async () => {
      moved = await hook.result.current.moveMany(['a', 'b'], 'site', 'Baustelle')
    })

    expect(moved).toBe(1)
    expect(rows().find((row) => row.id === 'b')?.folderId).toBe('old')
    expect(rows().find((row) => row.id === 'a')?.folderId).toBe('site')
    expect(toast.success).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('puts back a document whose request never arrived', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    const { hook, rows } = harness([file('a', 'old')])

    await act(async () => {
      await hook.result.current.moveMany(['a'], 'site', 'Baustelle')
    })

    expect(rows()[0]?.folderId).toBe('old')
    expect(toast.success).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledTimes(1)
  })

  it('does not ask for a document that is already there', async () => {
    const { hook } = harness([file('a', 'site')])
    let moved = -1
    await act(async () => {
      moved = await hook.result.current.moveMany(['a'], 'site', 'Baustelle')
    })
    expect(moved).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps no more than a few requests in flight', async () => {
    let inFlight = 0
    let peak = 0
    fetchMock.mockImplementation(async () => {
      inFlight += 1
      peak = Math.max(peak, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 0))
      inFlight -= 1
      return { ok: true, status: 200 }
    })
    const rowsIn = Array.from({ length: 12 }, (_, index) => file(`d${index}`, null))
    const { hook } = harness(rowsIn)

    await act(async () => {
      await hook.result.current.moveMany(rowsIn.map((row) => row.id), 'site', 'Baustelle')
    })

    expect(fetchMock).toHaveBeenCalledTimes(12)
    expect(peak).toBeLessThanOrEqual(4)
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
      expect.objectContaining({ body: JSON.stringify({ folderId: 'old' }) })
    )
    expect(rows()[0].folderId).toBe('old')
    expect(vi.mocked(toast.success).mock.lastCall).toHaveLength(1)
  })

  it.each([
    ['a folder only readable', answer(403, { code: 'FORBIDDEN' }), /may only read/],
    ['an IFC model bound for a restricted folder', answer(409, { details: { code: 'IFC_IN_RESTRICTED_FOLDER' } }), /IFC/],
    ['a folder deleted meanwhile', answer(404, { details: { reason: 'folder_deleted' } }), /no longer exists/],
    ['a failure that states nothing', answer(500), /try again/],
  ])('puts it back and says why for %s', async (_case, response, message) => {
    fetchMock.mockResolvedValue(response)
    const { hook, rows } = harness([file('a', 'old')])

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
