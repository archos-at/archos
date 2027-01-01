import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@/test-utils'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import type { FolderItem } from '../file-types'
import { useFolderTree } from './use-folder-tree'

const toastSuccess = vi.fn()
const toastError = vi.fn()
vi.mock('sonner', () => ({
  toast: { success: (...a: unknown[]) => toastSuccess(...a), error: (...a: unknown[]) => toastError(...a) },
}))

const FOLDERS: FolderItem[] = [
  { id: 'f-1', name: 'Planung', parentId: null, path: 'Planung' },
  { id: 'f-2', name: 'Statik', parentId: 'f-1', path: 'Planung/Statik' },
]

describe.each([
  ['a project', '/api/projects/proj-1/folders'],
  ['the Archiv', '/api/office-shelf/folders'],
])('useFolderTree over %s', (_name, foldersUrl) => {
  const reloadFiles = vi.fn().mockResolvedValue(undefined)
  const onSelectFolder = vi.fn()
  const calls: Array<{ method: string; path: string; body: unknown }> = []

  const render = () =>
    renderHook(() =>
      useFolderTree({ foldersUrl, selectedFolderId: null, onSelectFolder, reloadFiles })
    )

  const record = async (request: Request) => {
    const text = await request.text()
    calls.push({
      method: request.method,
      path: new URL(request.url).pathname,
      body: text ? JSON.parse(text) : null,
    })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    calls.length = 0
    server.use(
      http.get(foldersUrl, () => HttpResponse.json({ folders: FOLDERS })),
      http.post(foldersUrl, async ({ request }) => {
        await record(request)
        return HttpResponse.json({ folder: { id: 'f-9', name: 'Neu', parentId: null, path: 'Neu' } }, { status: 201 })
      }),
      http.patch(`${foldersUrl}/:id`, async ({ request }) => {
        await record(request)
        return HttpResponse.json({ folder: { id: 'f-2', name: 'Statik 2', parentId: 'f-1', path: 'Planung/Statik 2' } })
      }),
      http.delete(`${foldersUrl}/:id`, async ({ request }) => {
        await record(request)
        return HttpResponse.json({ documentsMoved: 2, foldersMoved: 0 })
      })
    )
  })

  afterEach(() => vi.unstubAllGlobals())

  it('a rename offers „Rückgängig“, which gives the folder its old name back', async () => {
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toEqual(FOLDERS))
    await act(async () => {
      await result.current.rename('f-2', 'Statik 2')
    })
    const [, options] = toastSuccess.mock.lastCall as [string, { action: { onClick: () => void } }]
    await act(async () => {
      options.action.onClick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(calls.map((call) => call.body)).toEqual([{ name: 'Statik 2' }, { name: 'Statik' }])
    expect(toastSuccess).toHaveBeenCalledTimes(1)
  })

  it('re-reads behind the tree it already has: only the first read is a first load', async () => {
    const { result } = render()
    expect(result.current.isFirstLoad).toBe(true)
    await waitFor(() => expect(result.current.folders).toEqual(FOLDERS))
    expect(result.current.isFirstLoad).toBe(false)

    let reread: Promise<unknown> = Promise.resolve()
    act(() => {
      reread = result.current.load()
    })
    expect(result.current.isLoading).toBe(true)
    expect(result.current.isFirstLoad).toBe(false)
    expect(result.current.folders).toEqual(FOLDERS)
    await act(async () => {
      await reread
    })
    expect(result.current.isLoading).toBe(false)
  })

  it('reports a failed read as an error with an empty tree', async () => {
    server.use(http.get(foldersUrl, () => HttpResponse.json({}, { status: 500 })))
    const { result } = render()
    await waitFor(() => expect(result.current.error).toBe(true))
    expect(result.current.folders).toEqual([])
  })

  it('keeps the tree it has when a re-read fails, instead of emptying it', async () => {
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toEqual(FOLDERS))

    server.use(http.get(foldersUrl, () => HttpResponse.json({}, { status: 503 })))
    await act(async () => {
      await result.current.load()
    })

    expect(result.current.folders).toEqual(FOLDERS)
    expect(result.current.error).toBe(false)
    expect(result.current.isLoading).toBe(false)
  })

  it('lets only the newest of two crossing reads commit', async () => {
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toEqual(FOLDERS))

    const NEU: FolderItem = { id: 'f-9', name: 'Neu', parentId: null, path: 'Neu' }
    let releaseOld: () => void = () => undefined
    const oldAnswered = new Promise<void>((resolve) => {
      releaseOld = resolve
    })
    let reads = 0
    server.use(
      http.get(foldersUrl, async () => {
        reads += 1
        if (reads === 1) {
          await oldAnswered
          return HttpResponse.json({ folders: FOLDERS })
        }
        return HttpResponse.json({ folders: [...FOLDERS, NEU] })
      })
    )

    let older: Promise<unknown> = Promise.resolve()
    act(() => {
      older = result.current.load()
    })
    await act(async () => {
      await result.current.load()
    })
    expect(result.current.folders).toEqual([...FOLDERS, NEU])

    releaseOld()
    await act(async () => {
      await older
    })
    expect(result.current.folders).toEqual([...FOLDERS, NEU])
    expect(result.current.isLoading).toBe(false)
  })

  it('puts a refused move back and says so', async () => {
    server.use(http.patch(`${foldersUrl}/:id`, () => HttpResponse.json({}, { status: 500 })))
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))

    await act(async () => {
      await result.current.move('f-2', null)
    })

    expect(result.current.folders.find((f) => f.id === 'f-2')?.parentId).toBe('f-1')
    expect(toastError).toHaveBeenCalled()
  })

  const taken = () =>
    HttpResponse.json(
      { error: 'A folder with this name already exists here.', code: 'BAD_REQUEST', details: { reason: 'folder-name-taken' } },
      { status: 400 }
    )

  it('says which name is in the way when a folder is moved next to its namesake, and reads the tree again', async () => {
    server.use(http.patch(`${foldersUrl}/:id`, taken))
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))
    const reads = vi.fn()
    server.use(http.get(foldersUrl, () => (reads(), HttpResponse.json({ folders: FOLDERS }))))

    await act(async () => {
      await result.current.move('f-2', null)
    })

    expect(result.current.folders.find((f) => f.id === 'f-2')?.parentId).toBe('f-1')
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/already has a folder named “Statik”/))
    await waitFor(() => expect(reads).toHaveBeenCalled())
  })

  it('says a taken name by name on a create and on a rename too', async () => {
    server.use(http.post(foldersUrl, taken), http.patch(`${foldersUrl}/:id`, taken))
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))

    await act(async () => {
      await result.current.create('Statik', 'f-1')
    })
    expect(toastError).toHaveBeenLastCalledWith('“Planung” already has a folder named “Statik”.')
    await act(async () => {
      await result.current.rename('f-2', 'Bestand')
    })
    expect(toastError).toHaveBeenLastCalledWith('“Planung” already has a folder named “Bestand”.')
  })

  it('says a create, a rename, a description or a delete failed when the network is down, and changes nothing', async () => {
    server.use(
      http.post(foldersUrl, () => HttpResponse.error()),
      http.patch(`${foldersUrl}/:id`, () => HttpResponse.error()),
      http.delete(`${foldersUrl}/:id`, () => HttpResponse.error())
    )
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))

    await act(async () => {
      expect(await result.current.create('Neu')).toBe(false)
      expect(await result.current.rename('f-2', 'Bestand')).toBe(false)
      expect(await result.current.describe('f-2', 'Nur Bestand')).toBe(false)
    })
    expect((await removeAnswering(result, 'f-1', true)).removed).toBe(false)
    expect(toastError.mock.calls.flat()).toEqual([
      expect.stringMatching(/not create folder/),
      expect.stringMatching(/could not be renamed/),
      expect.stringMatching(/description could not be saved/),
      expect.stringMatching(/could not be deleted/),
    ])
    expect(result.current.folders).toEqual(FOLDERS)
  })

  it('says a folder only readable is why, not „please try again"', async () => {
    server.use(http.patch(`${foldersUrl}/:id`, () => HttpResponse.json({ error: 'Forbidden' }, { status: 403 })))
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))

    await act(async () => {
      await result.current.move('f-2', null)
    })
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/may only read/))
  })

  it('offers the move back, and holds live re-reads while a move is on the wire', async () => {
    let release: () => void = () => undefined
    let tree = FOLDERS
    server.use(
      http.get(foldersUrl, () => HttpResponse.json({ folders: tree })),
      http.patch(`${foldersUrl}/:id`, async ({ request }) => {
        await record(request)
        await new Promise<void>((resolve) => {
          release = resolve
        })
        tree = [FOLDERS[0], { ...FOLDERS[1], parentId: null, path: 'Statik' }]
        return HttpResponse.json({ folder: {} })
      })
    )
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))

    let moving: Promise<void> = Promise.resolve()
    act(() => {
      moving = result.current.move('f-2', null)
    })
    expect(result.current.isMoving()).toBe(true)
    await waitFor(() => expect(calls).toHaveLength(1))
    await act(async () => {
      release()
      await moving
    })
    expect(result.current.isMoving()).toBe(false)

    const [, options] = toastSuccess.mock.lastCall as [string, { action: { onClick: () => void } }]
    act(() => options.action.onClick())
    await waitFor(() => expect(calls).toHaveLength(2))
    expect(calls[1]).toMatchObject({ method: 'PATCH', path: `${foldersUrl}/f-2`, body: { parentId: 'f-1' } })
    await act(async () => {
      release()
    })
  })

  it('asks before deleting, and says the documents are re-filed rather than deleted', async () => {
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))

    const { question, removed } = await removeAnswering(result, 'f-1', true)

    expect(question).toContain('Planung')
    expect(removed).toBe(true)
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: `${foldersUrl}/f-1` })
    expect(reloadFiles).toHaveBeenCalledWith(true)
  })

  it('deletes nothing when the reader declines', async () => {
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))

    const { removed } = await removeAnswering(result, 'f-1', false)
    expect(removed).toBe(false)
    expect(calls).toEqual([])
  })
})

type TreeResult = { current: ReturnType<typeof useFolderTree> }

async function removeAnswering(result: TreeResult, folderId: string, ok: boolean): Promise<{ question: string; removed: boolean }> {
  let done: Promise<boolean> = Promise.resolve(false)
  act(() => {
    done = result.current.remove(folderId)
  })
  await waitFor(() => expect(result.current.deleteConfirm).not.toBeNull())
  const question = result.current.deleteConfirm?.question ?? ''
  let removed = false
  await act(async () => {
    if (ok) void result.current.deleteConfirm?.confirm()
    else result.current.deleteConfirm?.cancel()
    removed = await done
  })
  return { question, removed }
}

describe('useFolderTree over a shelf with a Papierkorb', () => {
  const foldersUrl = '/api/projects/proj-1/folders'
  const binHref = '/app/projects/proj-1/files/bin'
  const reloadFiles = vi.fn().mockResolvedValue(undefined)
  const render = () =>
    renderHook(() =>
      useFolderTree({ foldersUrl, selectedFolderId: null, onSelectFolder: vi.fn(), reloadFiles, binHref })
    )

  beforeEach(() => {
    vi.clearAllMocks()
    server.use(http.get(foldersUrl, () => HttpResponse.json({ folders: FOLDERS })))
  })

  afterEach(() => vi.unstubAllGlobals())

  it('asks about the bin, not about re-filing, and the toast leads to it with the purge date', async () => {
    server.use(
      http.delete(`${foldersUrl}/:id`, () =>
        HttpResponse.json({ documentsBinned: 3, foldersBinned: 2, purgeAfter: '2026-10-20T03:00:00.000Z' })
      )
    )
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))

    const { question, removed } = await removeAnswering(result, 'f-1', true)

    expect(removed).toBe(true)
    expect(question).toMatch(/Papierkorb|bin/)
    expect(question).not.toMatch(/verschoben|move to/)
    const [message, options] = toastSuccess.mock.calls[0] as [
      string,
      { action?: { label: string; onClick: () => void }; cancel?: { label: string } },
    ]
    expect(message).toMatch(/2026/)
    expect(options.cancel?.label).toMatch(/Papierkorb|Bin/)
    expect(options.action?.label).toMatch(/Rückgängig|Undo/)

    const restored = vi.fn()
    server.use(
      http.post(`/api/projects/proj-1/bin/f-1/restore`, () => {
        restored()
        return HttpResponse.json({ restoredTo: 'original', folders: 2, documents: 3 })
      })
    )
    await act(async () => {
      options.action?.onClick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await waitFor(() => expect(restored).toHaveBeenCalled())
  })

  it('names a refusal for a subtree holding content the reader may not delete', async () => {
    server.use(
      http.delete(`${foldersUrl}/:id`, () =>
        HttpResponse.json(
          { error: 'This folder holds content you may not delete.', details: { reason: 'folder-contents-protected' } },
          { status: 403 }
        )
      )
    )
    const { result } = render()
    await waitFor(() => expect(result.current.folders).toHaveLength(2))

    await removeAnswering(result, 'f-1', true)

    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/nicht löschen dürfen|may not delete/))
    expect(reloadFiles).not.toHaveBeenCalled()
  })
})

describe('useFolderTree when what it asks for takes a moment or is not there', () => {
  const foldersUrl = '/api/projects/proj-1/folders'
  const reloadFiles = vi.fn().mockResolvedValue(undefined)
  const onSelectFolder = vi.fn()
  let folders: FolderItem[] = FOLDERS
  let reads = 0
  const render = (selected: string | null) =>
    renderHook(
      ({ selectedFolderId }) => useFolderTree({ foldersUrl, selectedFolderId, onSelectFolder, reloadFiles }),
      { initialProps: { selectedFolderId: selected } }
    )

  beforeEach(() => {
    vi.clearAllMocks()
    folders = FOLDERS
    reads = 0
    server.use(
      http.get(foldersUrl, () => {
        reads += 1
        return HttpResponse.json({ folders })
      })
    )
  })

  it('keeps the delete dialog open until the server has answered', async () => {
    let answer: () => void = () => undefined
    server.use(
      http.delete(`${foldersUrl}/:id`, async () => {
        await new Promise<void>((resolve) => {
          answer = resolve
        })
        return HttpResponse.json({ documentsMoved: 0 })
      })
    )
    const { result } = render(null)
    await waitFor(() => expect(result.current.folders).toHaveLength(2))
    let removed: Promise<boolean> = Promise.resolve(false)
    act(() => {
      removed = result.current.remove('f-1')
    })
    await waitFor(() => expect(result.current.deleteConfirm).not.toBeNull())
    let confirmed: Promise<void> = Promise.resolve()
    act(() => {
      confirmed = result.current.deleteConfirm!.confirm()
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(result.current.deleteConfirm).not.toBeNull()

    await act(async () => {
      answer()
      await confirmed
    })
    expect(await removed).toBe(true)
    expect(result.current.deleteConfirm).toBeNull()
  })

  it('says that the folder in the address is not there, and leaves it, after reading the tree once more', async () => {
    render('gone')
    await waitFor(() => expect(onSelectFolder).toHaveBeenCalledWith(null, { replace: true }))
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/Ordner|folder/), { id: 'folder-gone' })
    expect(reads).toBe(2)
  })

  it('stays with a folder that was made since the tree was read', async () => {
    const { rerender, result } = render(null)
    await waitFor(() => expect(result.current.folders).toHaveLength(2))
    folders = [...FOLDERS, { id: 'f-new', name: 'Neu', parentId: null, path: 'Neu' }]
    rerender({ selectedFolderId: 'f-new' })
    await waitFor(() => expect(result.current.folders).toHaveLength(3))
    expect(onSelectFolder).not.toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()
  })

  it('goes to the parent when the reader deletes the folder they stand under, without calling it missing', async () => {
    server.use(
      http.delete(`${foldersUrl}/:id`, () => {
        folders = []
        return HttpResponse.json({ documentsMoved: 0 })
      })
    )
    const { result } = render('f-2')
    await waitFor(() => expect(result.current.folders).toHaveLength(2))
    await removeAnswering(result, 'f-1', true)
    await waitFor(() => expect(result.current.folders).toHaveLength(0))

    expect(onSelectFolder.mock.calls).toEqual([[null, { replace: true }]])
    expect(toastError).not.toHaveBeenCalled()
  })
})
