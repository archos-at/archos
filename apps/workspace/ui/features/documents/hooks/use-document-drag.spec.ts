import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { toast } from 'sonner'
import { LEGACY_FOLDER_DRAG_TYPE } from './legacy-drag-types'
import {
  DOCUMENT_DRAG_TYPE,
  DOCUMENT_IDS_DRAG_TYPE,
  FOLDER_DRAG_TYPE,
  SELECTION_DRAG_TYPE,
  documentDragProps,
  draggedItems,
  downloadUrlOf,
  draggedFolderId,
  folderDragProps,
  isExternalFileDrag,
  isInternalDragActive,
  SPRING_OPEN_MS,
  useFolderDropTarget,
} from './use-document-drag'
import { documentKey, folderKey } from '../lib/selection-key'

const transfer = (types: string[], data: Record<string, string> = {}) =>
  ({
    types,
    getData: (key: string) => data[key] ?? '',
    setData: vi.fn(),
  }) as unknown as DataTransfer

describe('telling an internal drag from an upload', () => {
  it('recognises a desktop file drag', () => {
    expect(isExternalFileDrag(transfer(['Files']))).toBe(true)
  })

  it('does not mistake an in-app document drag for one', () => {
    expect(isExternalFileDrag(transfer([DOCUMENT_DRAG_TYPE]))).toBe(false)
  })

  it('treats a missing dataTransfer as not-an-upload rather than throwing', () => {
    expect(isExternalFileDrag(null)).toBe(false)
  })
})

describe('documentDragProps', () => {
  it('carries the document id under our own MIME type', () => {
    const props = documentDragProps('doc-1')
    const dt = transfer([])
    props.onDragStart({ dataTransfer: dt } as unknown as React.DragEvent)

    expect(dt.setData).toHaveBeenCalledWith(DOCUMENT_DRAG_TYPE, 'doc-1')
    expect(dt.effectAllowed).toBe('copyMove')
  })
})

describe('dragging a file out of the browser', () => {
  it('names the file and where to fetch it, so the desktop or a mail can take it', () => {
    expect(downloadUrlOf('d 1', { filename: 'Plan: EG.pdf', contentType: 'application/pdf' }, 'https://app.test')).toBe(
      'application/pdf:Plan_ EG.pdf:https://app.test/api/documents/d%201/download?redirect=1'
    )
  })

  it('carries a DownloadURL for one file, and none for a selection', () => {
    const one = transfer([])
    documentDragProps('doc-1', null, null, { filename: 'Plan.pdf' }).onDragStart({ dataTransfer: one } as unknown as React.DragEvent)
    expect(one.setData).toHaveBeenCalledWith('DownloadURL', expect.stringMatching(/^application\/octet-stream:Plan\.pdf:/))

    const many = transfer([])
    Object.assign(many, { setDragImage: vi.fn() })
    const group = { keysWith: () => ['document:doc-1', 'document:doc-2'] as const, label: (count: number) => `${count} files` }
    documentDragProps('doc-1', null, group, { filename: 'Plan.pdf' }).onDragStart({ dataTransfer: many } as unknown as React.DragEvent)
    expect(many.setData).not.toHaveBeenCalledWith('DownloadURL', expect.anything())
  })
})

describe('dragging a selection', () => {
  const group = (ids: string[]) => ({
    keysWith: vi.fn(() => ids.map((id) => (id.startsWith('folder-') ? folderKey(id) : documentKey(id)))),
    label: (count: number) => `${count} files`,
  })

  it('carries every selected id when the grabbed file is part of a selection', () => {
    const dt = transfer([])
    Object.assign(dt, { setDragImage: vi.fn() })
    documentDragProps('doc-2', null, group(['doc-1', 'doc-2', 'doc-3'])).onDragStart({
      dataTransfer: dt,
    } as unknown as React.DragEvent)

    expect(dt.setData).toHaveBeenCalledWith(DOCUMENT_IDS_DRAG_TYPE, JSON.stringify(['doc-1', 'doc-2', 'doc-3']))
    expect(dt.setDragImage).toHaveBeenCalled()
  })

  it('carries the selected folders as keys beside the files, and counts them all in the drag image', () => {
    const dt = transfer([])
    Object.assign(dt, { setDragImage: vi.fn() })
    documentDragProps('doc-1', null, group(['folder-1', 'doc-1'])).onDragStart({ dataTransfer: dt } as unknown as React.DragEvent)

    expect(dt.setData).toHaveBeenCalledWith(SELECTION_DRAG_TYPE, JSON.stringify(['folder:folder-1', 'document:doc-1']))
    expect(dt.setData).not.toHaveBeenCalledWith(DOCUMENT_IDS_DRAG_TYPE, expect.anything())
    expect(dt.setDragImage).toHaveBeenCalled()
  })

  it('a selected folder grabbed carries the whole selection, not a single folder move', () => {
    const dt = transfer([])
    Object.assign(dt, { setDragImage: vi.fn() })
    folderDragProps('folder-1', null, group(['folder-1', 'doc-1'])).onDragStart({
      dataTransfer: dt,
      stopPropagation: vi.fn(),
    } as unknown as React.DragEvent)

    expect(dt.setData).toHaveBeenCalledWith(SELECTION_DRAG_TYPE, JSON.stringify(['folder:folder-1', 'document:doc-1']))
    expect(dt.setData).not.toHaveBeenCalledWith(FOLDER_DRAG_TYPE, expect.anything())
  })

  it('reads the carried keys back, and a plain file drag as one document key', () => {
    const many = { getData: (type: string) => (type === SELECTION_DRAG_TYPE ? JSON.stringify(['folder:f', 'document:d']) : '') }
    expect(draggedItems(many as unknown as DataTransfer)).toEqual(['folder:f', 'document:d'])
    const one = { getData: (type: string) => (type === DOCUMENT_DRAG_TYPE ? 'd' : '') }
    expect(draggedItems(one as unknown as DataTransfer)).toEqual(['document:d'])
  })

  it('carries one id alone when the grabbed file is not selected', () => {
    const dt = transfer([])
    documentDragProps('doc-9', null, group(['doc-9'])).onDragStart({ dataTransfer: dt } as unknown as React.DragEvent)

    expect(dt.setData).not.toHaveBeenCalledWith(DOCUMENT_IDS_DRAG_TYPE, expect.anything())
  })
})

describe('folderDragProps', () => {
  it('carries the folder id twice, and the second one is the point', () => {
    const props = folderDragProps('folder-1')
    const dt = transfer([])
    props.onDragStart({ dataTransfer: dt, stopPropagation: vi.fn() } as unknown as React.DragEvent)

    expect(dt.setData).toHaveBeenCalledWith(FOLDER_DRAG_TYPE, 'folder-1')
    expect(dt.setData).toHaveBeenCalledWith(`${FOLDER_DRAG_TYPE}:folder-1`, '')
  })

  it('reads the id back off the type list', () => {
    expect(draggedFolderId(transfer([FOLDER_DRAG_TYPE, `${FOLDER_DRAG_TYPE}:folder-9`]))).toBe(
      'folder-9',
    )
    expect(draggedFolderId(transfer([DOCUMENT_DRAG_TYPE]))).toBeNull()
  })
})

describe('useFolderDropTarget', () => {
  const dragEvent = (dt: DataTransfer, currentTarget?: unknown) =>
    ({
      dataTransfer: dt,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      currentTarget: currentTarget ?? { contains: () => false },
      relatedTarget: null,
    }) as unknown as React.DragEvent

  const setup = (options: Partial<Parameters<typeof useFolderDropTarget>[0]> = {}) => {
    const onDropDocument = vi.fn()
    const onDropFolder = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({
        folderId: 'target',
        onDropDocument,
        ...options,
      }),
    )
    return { result, onDropDocument, onDropFolder }
  }

  it('takes a document and reports where it lands', () => {
    const { result, onDropDocument } = setup()
    const dt = transfer([DOCUMENT_DRAG_TYPE], { [DOCUMENT_DRAG_TYPE]: 'doc-1' })

    act(() => result.current.dropProps.onDrop(dragEvent(dt)))
    expect(onDropDocument).toHaveBeenCalledWith(['document:doc-1'], 'target', 'move')
  })

  it('hands over the whole selection a drag carried', () => {
    const { result, onDropDocument } = setup()
    const dt = transfer([DOCUMENT_DRAG_TYPE, DOCUMENT_IDS_DRAG_TYPE], {
      [DOCUMENT_DRAG_TYPE]: 'doc-1',
      [DOCUMENT_IDS_DRAG_TYPE]: JSON.stringify(['doc-1', 'doc-2']),
    })

    act(() => result.current.dropProps.onDrop(dragEvent(dt)))
    expect(onDropDocument).toHaveBeenCalledWith(['document:doc-1', 'document:doc-2'], 'target', 'move')
  })

  it('copies instead of moving while Alt (Option) is held, with the „+“ cursor, as Finder does', () => {
    const { result, onDropDocument } = setup()
    const picked = documentDragProps('doc-1')
    act(() => picked.onDragStart({ dataTransfer: transfer([]) } as unknown as React.DragEvent))
    const dt = transfer([DOCUMENT_DRAG_TYPE], { [DOCUMENT_DRAG_TYPE]: 'doc-1' })
    const over = { ...dragEvent(dt), altKey: true } as React.DragEvent
    act(() => result.current.dropProps.onDragOver(over))
    expect(over.dataTransfer.dropEffect).toBe('copy')
    act(() => result.current.dropProps.onDrop({ ...dragEvent(dt), altKey: true } as React.DragEvent))
    expect(onDropDocument).toHaveBeenCalledWith(['document:doc-1'], 'target', 'copy')
    picked.onDragEnd()
  })

  it('copies on an Alt drop a selection that carries folders, folders and all', () => {
    const { result, onDropDocument } = setup()
    const props = folderDragProps('f9', null, { keysWith: () => ['folder:f9', 'document:doc-1'], label: () => '2' })
    const started = { dataTransfer: { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: 'all' }, stopPropagation: vi.fn() }
    act(() => props.onDragStart(started as unknown as React.DragEvent))
    expect(started.dataTransfer.effectAllowed).toBe('copyMove')
    const dt = transfer([DOCUMENT_DRAG_TYPE, SELECTION_DRAG_TYPE], { [SELECTION_DRAG_TYPE]: JSON.stringify(['folder:f9', 'document:doc-1']) })
    const over = { ...dragEvent(dt), altKey: true } as React.DragEvent
    act(() => result.current.dropProps.onDragOver(over))
    expect(over.dataTransfer.dropEffect).toBe('copy')
    act(() => result.current.dropProps.onDrop({ ...dragEvent(dt), altKey: true } as React.DragEvent))
    expect(onDropDocument).toHaveBeenCalledWith(['folder:f9', 'document:doc-1'], 'target', 'copy')
    props.onDragEnd()
  })

  it('copies one folder dropped with Alt through the copy run, even where a folder of its name already lies', () => {
    const onDropDocument = vi.fn()
    const onDropFolder = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({ folderId: 'target', onDropDocument, onDropFolder, canAcceptFolder: () => 'name taken' })
    )
    const dt = transfer([FOLDER_DRAG_TYPE, `${FOLDER_DRAG_TYPE}:f9`], { [FOLDER_DRAG_TYPE]: 'f9' })
    const over = { ...dragEvent(dt), altKey: true } as React.DragEvent
    act(() => result.current.dropProps.onDragOver(over))
    expect(over.dataTransfer.dropEffect).toBe('copy')
    act(() => result.current.dropProps.onDrop({ ...dragEvent(dt), altKey: true } as React.DragEvent))
    expect(onDropDocument).toHaveBeenCalledWith(['folder:f9'], 'target', 'copy')
    expect(onDropFolder).not.toHaveBeenCalled()
  })

  it('refuses an upload — that drop belongs to the workspace', () => {
    const { result, onDropDocument } = setup()
    const event = dragEvent(transfer(['Files']))

    act(() => result.current.dropProps.onDragOver(event))
    expect(result.current.isOver).toBe(false)
    act(() => result.current.dropProps.onDrop(event))
    expect(onDropDocument).not.toHaveBeenCalled()
    expect(event.preventDefault).not.toHaveBeenCalled()
  })

  it('lets an upload drag leave the tile — the workspace counted its entry', () => {
    const { result } = setup()
    const event = dragEvent(transfer(['Files']))

    act(() => result.current.dropProps.onDragLeave(event))
    expect(event.stopPropagation).not.toHaveBeenCalled()
  })

  it('does not take folders at all when the surface cannot move them', () => {
    const { result } = setup()
    act(() =>
      result.current.dropProps.onDragOver(
        dragEvent(transfer([FOLDER_DRAG_TYPE, `${FOLDER_DRAG_TYPE}:folder-1`])),
      ),
    )
    expect(result.current.isOver).toBe(false)
  })

  it('highlights for a folder the caller accepts, and not for one it refuses', () => {
    const onDropFolder = vi.fn()
    const canAcceptFolder = (dragged: string) => dragged === 'ok'
    const { result } = renderHook(() =>
      useFolderDropTarget({
        folderId: 'target',
        onDropDocument: vi.fn(),
        onDropFolder,
        canAcceptFolder,
      }),
    )

    act(() =>
      result.current.dropProps.onDragOver(
        dragEvent(transfer([FOLDER_DRAG_TYPE, `${FOLDER_DRAG_TYPE}:nope`])),
      ),
    )
    expect(result.current.isOver).toBe(false)

    act(() =>
      result.current.dropProps.onDragOver(
        dragEvent(transfer([FOLDER_DRAG_TYPE, `${FOLDER_DRAG_TYPE}:ok`])),
      ),
    )
    expect(result.current.isOver).toBe(true)

    act(() =>
      result.current.dropProps.onDrop(
        dragEvent(
          transfer([FOLDER_DRAG_TYPE, `${FOLDER_DRAG_TYPE}:ok`], { [FOLDER_DRAG_TYPE]: 'ok' }),
        ),
      ),
    )
    expect(onDropFolder).toHaveBeenCalledWith('ok', 'target')
  })

  it('takes a folder drag written under the type a tab one release old uses', () => {
    const onDropFolder = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({
        folderId: 'target',
        onDropDocument: vi.fn(),
        onDropFolder,
      }),
    )

    act(() =>
      result.current.dropProps.onDragOver(
        dragEvent(transfer([LEGACY_FOLDER_DRAG_TYPE, `${LEGACY_FOLDER_DRAG_TYPE}:ok`])),
      ),
    )
    expect(result.current.isOver).toBe(true)

    act(() =>
      result.current.dropProps.onDrop(
        dragEvent(transfer([LEGACY_FOLDER_DRAG_TYPE, `${LEGACY_FOLDER_DRAG_TYPE}:ok`], { [LEGACY_FOLDER_DRAG_TYPE]: 'ok' })),
      ),
    )
    expect(onDropFolder).toHaveBeenCalledWith('ok', 'target')
  })

  it('takes a folder it must refuse for a reason, rings red and says the reason on release', () => {
    const onDropFolder = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({
        folderId: 'f1',
        onDropDocument: vi.fn(),
        onDropFolder,
        canAcceptFolder: () => '„Planung“ already has a folder named „Statik“.',
      })
    )
    const dt = transfer([FOLDER_DRAG_TYPE, `${FOLDER_DRAG_TYPE}:f9`], { [FOLDER_DRAG_TYPE]: 'f9' })
    const over = {
      dataTransfer: dt,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      currentTarget: { contains: () => false },
      relatedTarget: null,
    } as unknown as React.DragEvent
    act(() => result.current.dropProps.onDragOver(over))
    expect(over.dataTransfer.dropEffect).toBe('none')
    expect(result.current.refuses).toBe(true)

    const said = vi.spyOn(toast, 'error').mockImplementation(() => 'id')
    act(() => result.current.dropProps.onDrop(over))
    expect(onDropFolder).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith(expect.stringMatching(/Statik/))
  })

  it('refuses a folder drag whose id it cannot read', () => {
    const { result } = renderHook(() =>
      useFolderDropTarget({
        folderId: 'target',
        onDropDocument: vi.fn(),
        onDropFolder: vi.fn(),
      }),
    )
    act(() => result.current.dropProps.onDragOver(dragEvent(transfer([FOLDER_DRAG_TYPE]))))
    expect(result.current.isOver).toBe(false)
  })

  it('keeps the highlight when the pointer crosses the tile’s own children', () => {
    const { result } = setup()
    const dt = transfer([DOCUMENT_DRAG_TYPE])
    act(() => result.current.dropProps.onDragOver(dragEvent(dt)))
    expect(result.current.isOver).toBe(true)

    const tile = document.createElement('div')
    const label = document.createElement('span')
    tile.append(label)

    act(() =>
      result.current.dropProps.onDragLeave({
        stopPropagation: vi.fn(),
        currentTarget: tile,
        relatedTarget: label,
      } as unknown as React.DragEvent),
    )
    expect(result.current.isOver).toBe(true)
  })

  it('drops the highlight when the pointer genuinely leaves', () => {
    const { result } = setup()
    act(() => result.current.dropProps.onDragOver(dragEvent(transfer([DOCUMENT_DRAG_TYPE]))))
    expect(result.current.isOver).toBe(true)

    act(() =>
      result.current.dropProps.onDragLeave({
        stopPropagation: vi.fn(),
        currentTarget: document.createElement('div'),
        relatedTarget: document.createElement('span'),
      } as unknown as React.DragEvent),
    )
    expect(result.current.isOver).toBe(false)
  })
})

describe('useFolderDropTarget — desktop files onto a folder', () => {
  const plan = new File(['x'], 'Plan.pdf', { type: 'application/pdf' })
  const fileTransfer = () =>
    ({ types: ['Files'], files: [plan], items: [], dropEffect: 'none' }) as unknown as DataTransfer
  const dragEvent = (dt: DataTransfer) =>
    ({
      dataTransfer: dt,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      currentTarget: { contains: () => false },
      relatedTarget: null,
    }) as unknown as React.DragEvent

  it('claims the drop for itself, so the files land in this folder and not the one on screen', async () => {
    const onDropFiles = vi.fn()
    const onFileAim = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({ folderId: 'f1', onDropDocument: vi.fn(), onDropFiles, onFileAim })
    )
    const over = dragEvent(fileTransfer())

    act(() => result.current.dropProps.onDragOver(over))
    expect(over.preventDefault).toHaveBeenCalled()
    expect(over.stopPropagation).toHaveBeenCalled()
    expect(over.dataTransfer.dropEffect).toBe('copy')
    expect(result.current.isOver).toBe(true)
    expect(result.current.refuses).toBe(false)
    expect(onFileAim).toHaveBeenLastCalledWith({ folderId: 'f1', refusal: null })

    await act(async () => {
      result.current.dropProps.onDrop(dragEvent(fileTransfer()))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(onDropFiles).toHaveBeenCalledWith([plan], { truncated: false, unreadable: 0 }, 'f1')
    expect(onFileAim).toHaveBeenLastCalledWith(null)
    expect(result.current.isOver).toBe(false)
  })

  it('names the folder it is aimed at once per entry, not on every dragover', () => {
    const onFileAim = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({ folderId: 'f1', onDropDocument: vi.fn(), onDropFiles: vi.fn(), onFileAim })
    )
    act(() => {
      result.current.dropProps.onDragOver(dragEvent(fileTransfer()))
      result.current.dropProps.onDragOver(dragEvent(fileTransfer()))
    })
    expect(onFileAim).toHaveBeenCalledTimes(1)
    act(() => result.current.dropProps.onDragLeave(dragEvent(fileTransfer())))
    expect(onFileAim).toHaveBeenLastCalledWith(null)
  })

  it('a read-only folder says why and takes nothing', async () => {
    const onDropFiles = vi.fn()
    const onFileAim = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({
        folderId: 'f3',
        onDropDocument: vi.fn(),
        onDropFiles,
        refusal: 'Nur lesen',
        onFileAim,
      })
    )
    const over = dragEvent(fileTransfer())
    act(() => result.current.dropProps.onDragOver(over))
    expect(over.dataTransfer.dropEffect).toBe('none')
    expect(result.current.refuses).toBe(true)
    expect(onFileAim).toHaveBeenLastCalledWith({ folderId: 'f3', refusal: 'Nur lesen' })

    const drop = dragEvent(fileTransfer())
    await act(async () => {
      result.current.dropProps.onDrop(drop)
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(drop.preventDefault).toHaveBeenCalled()
    expect(onDropFiles).not.toHaveBeenCalled()
  })

  it('clears its highlight however the drag ends', () => {
    const { result } = renderHook(() =>
      useFolderDropTarget({ folderId: 'f1', onDropDocument: vi.fn(), onDropFiles: vi.fn() })
    )
    act(() => result.current.dropProps.onDragOver(dragEvent(fileTransfer())))
    expect(result.current.isOver).toBe(true)
    act(() => {
      window.dispatchEvent(new Event('dragend'))
    })
    expect(result.current.isOver).toBe(false)
  })
})

describe('an internal drag in progress', () => {
  const start = () =>
    documentDragProps('doc-1').onDragStart({
      dataTransfer: { setData: vi.fn(), effectAllowed: 'all' },
    } as unknown as React.DragEvent)

  const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('is known from the drag start until the drop, wherever it lands, and still while the drop is handled', async () => {
    start()
    expect(isInternalDragActive()).toBe(true)
    let duringDrop: boolean | null = null
    const target = document.createElement('div')
    document.body.appendChild(target)
    target.addEventListener('drop', () => {
      duringDrop = isInternalDragActive()
    })
    target.dispatchEvent(new Event('drop', { bubbles: true }))
    expect(duringDrop).toBe(true)
    await nextTask()
    expect(isInternalDragActive()).toBe(false)
    target.remove()
  })

  it('ends on a cancelled drag too', async () => {
    start()
    window.dispatchEvent(new Event('dragend'))
    await nextTask()
    expect(isInternalDragActive()).toBe(false)
  })
})

describe('useFolderDropTarget — carrying a move', () => {
  const docTransfer = () =>
    ({
      types: [DOCUMENT_DRAG_TYPE],
      getData: (type: string) => (type === DOCUMENT_DRAG_TYPE ? 'doc-1' : ''),
      dropEffect: 'none',
    }) as unknown as DataTransfer
  const event = (dt: DataTransfer) =>
    ({
      dataTransfer: dt,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      currentTarget: { contains: () => false },
      relatedTarget: null,
    }) as unknown as React.DragEvent
  const pickUp = (from: string | null) =>
    documentDragProps('doc-1', from).onDragStart({
      dataTransfer: { setData: vi.fn(), effectAllowed: 'all' },
    } as unknown as React.DragEvent)

  afterEach(async () => {
    vi.useRealTimers()
    window.dispatchEvent(new Event('dragend'))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  it('refuses a selection onto a folder it carries, or into one below it, as Finder does', () => {
    const group = { keysWith: () => ['document:doc-1', 'folder:f1'] as const, label: (count: number) => `${count} items` }
    documentDragProps('doc-1', null, group as never).onDragStart({
      dataTransfer: { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: 'all' },
    } as unknown as React.DragEvent)
    const tree: Record<string, string | null> = { f1: null, f2: 'f1', f3: null }
    const inside = (dragged: string, target: string | null) => {
      for (let at = target; at; at = tree[at] ?? null) if (at === dragged) return false
      return true
    }
    const target = (folderId: string) =>
      renderHook(() => useFolderDropTarget({ folderId, onDropDocument: vi.fn(), onDropFolder: vi.fn(), canAcceptFolder: inside })).result
    for (const refused of ['f1', 'f2']) {
      const over = event(docTransfer())
      const drop = target(refused)
      act(() => drop.current.dropProps.onDragOver(over))
      expect(over.preventDefault).not.toHaveBeenCalled()
    }
    const elsewhere = event(docTransfer())
    const drop = target('f3')
    act(() => drop.current.dropProps.onDragOver(elsewhere))
    expect(elsewhere.preventDefault).toHaveBeenCalled()
  })

  it('opens a folder the drag is held over, and not one it only passes', () => {
    vi.useFakeTimers()
    const onSpringOpen = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({ folderId: 'f1', onDropDocument: vi.fn(), onSpringOpen })
    )

    act(() => result.current.dropProps.onDragOver(event(docTransfer())))
    act(() => vi.advanceTimersByTime(SPRING_OPEN_MS / 2))
    act(() => result.current.dropProps.onDragLeave(event(docTransfer())))
    act(() => vi.advanceTimersByTime(SPRING_OPEN_MS))
    expect(onSpringOpen).not.toHaveBeenCalled()

    act(() => result.current.dropProps.onDragOver(event(docTransfer())))
    act(() => vi.advanceTimersByTime(SPRING_OPEN_MS / 2))
    act(() => result.current.dropProps.onDragOver(event(docTransfer())))
    act(() => vi.advanceTimersByTime(SPRING_OPEN_MS / 2))
    expect(onSpringOpen).toHaveBeenCalledTimes(1)
    expect(result.current.isOver).toBe(false)
  })

  it('does not open a folder for a folder dragged over itself or its own subtree', () => {
    vi.useFakeTimers()
    const onSpringOpen = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({
        folderId: 'child',
        onDropDocument: vi.fn(),
        onDropFolder: vi.fn(),
        canAcceptFolder: () => false,
        onSpringOpen,
      })
    )
    act(() => result.current.dropProps.onDragOver(event(transfer([FOLDER_DRAG_TYPE, `${FOLDER_DRAG_TYPE}:parent`]))))
    act(() => vi.advanceTimersByTime(SPRING_OPEN_MS * 2))
    expect(onSpringOpen).not.toHaveBeenCalled()
  })

  it('refuses a move into a folder the reader may only read, visibly, and moves nothing', () => {
    const onDropDocument = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({ folderId: 'f3', onDropDocument, refusal: 'Nur lesen' })
    )
    const over = event(docTransfer())
    act(() => result.current.dropProps.onDragOver(over))
    expect(over.preventDefault).toHaveBeenCalled()
    expect(over.dataTransfer.dropEffect).toBe('none')
    expect(result.current.refuses).toBe(true)

    const said = vi.spyOn(toast, 'error').mockImplementation(() => 'id')
    act(() => result.current.dropProps.onDrop(event(docTransfer())))
    expect(onDropDocument).not.toHaveBeenCalled()
    expect(said).toHaveBeenCalledWith('Nur lesen')
  })

  it('as the level on screen, takes a document from elsewhere and not one already in it', () => {
    const onDropDocument = vi.fn()
    const { result } = renderHook(() =>
      useFolderDropTarget({ folderId: 'f1', onDropDocument, onlyFromElsewhere: true })
    )

    pickUp('f1')
    const own = event(docTransfer())
    act(() => result.current.dropProps.onDragOver(own))
    expect(own.preventDefault).not.toHaveBeenCalled()
    act(() => result.current.dropProps.onDrop(event(docTransfer())))
    expect(onDropDocument).not.toHaveBeenCalled()

    pickUp(null)
    const carried = event(docTransfer())
    act(() => result.current.dropProps.onDragOver(carried))
    expect(carried.preventDefault).toHaveBeenCalled()
    expect(carried.dataTransfer.dropEffect).toBe('move')
    act(() => result.current.dropProps.onDrop(event(docTransfer())))
    expect(onDropDocument).toHaveBeenCalledWith(['document:doc-1'], 'f1', 'move')
  })
})
