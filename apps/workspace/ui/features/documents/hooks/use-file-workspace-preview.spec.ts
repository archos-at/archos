import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@/test-utils'
import { useChatStore } from '@/features/chat/store'
import type { FileItem } from '../file-types'
import { useFilePreviewStore } from '../stores/file-preview-store'
import type { FileShelf } from '../lib/file-shelf'
import type { FileWorkspaceListing } from './use-file-workspace-listing'
import { useFileWorkspacePreview } from './use-file-workspace-preview'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/office-shelf',
  useSearchParams: () => new URLSearchParams(''),
}))

const file = (id: string): FileItem => ({ id, filename: `${id}.pdf`, folderId: null }) as FileItem

const shelf = { source: 'office', documentScope: 'officeShelf', projectId: null, canManage: true, canCollaborate: false, showModels: false } as unknown as FileShelf

const copyItems = vi.fn()

const shown = (): FileItem | null => useFilePreviewStore.getState().file

const resetStores = (): void => {
  useFilePreviewStore.setState({ file: null, mode: 'modal', hidden: false, handoff: false, keepsSubject: false, viewerTarget: null, context: {} })
  useChatStore.setState({ composerSubject: null })
}

function stateWith(files: FileItem[], hits: FileItem[]): FileWorkspaceListing {
  return {
    files,
    setFiles: vi.fn(),
    reloadSummary: vi.fn(),
    reloadQuietly: vi.fn(),
    pagedView: false,
    linked: { settled: true },
    listing: { complete: true },
    search: { semantic: { hits } },
  } as unknown as FileWorkspaceListing
}

describe('opening a file from the shelf (useFileWorkspacePreview)', () => {
  afterEach(resetStores)

  it('opens a search hit that lives in a folder the listing has not loaded', () => {
    const hit = file('in-subfolder')
    const { result } = renderHook(() => useFileWorkspacePreview({ copyItems, shelf, state: stateWith([file('at-root')], [hit]) }))
    act(() => result.current.selectFile(hit.id))
    expect(shown()?.id).toBe(hit.id)
  })

  it('keeps an open file open when it leaves the loaded level, and closes it once deleted', () => {
    const held = file('d1')
    const { result, rerender } = renderHook(
      ({ files }: { files: FileItem[] }) => useFileWorkspacePreview({ copyItems, shelf, state: stateWith(files, []) }),
      { initialProps: { files: [held] } }
    )
    act(() => result.current.selectFile(held.id))
    rerender({ files: [] })
    expect(shown()?.id).toBe(held.id)
    act(() => result.current.handlers.onDeleted(held.id))
    expect(shown()).toBeNull()
  })

  it('shows in the list where a page was put from its own menu, and reads the level again after a move to a folder', () => {
    const state = stateWith([file('d1'), file('d2')], [])
    const { result } = renderHook(() => useFileWorkspacePreview({ copyItems, shelf, state }))
    const listed = (): FileItem[] =>
      vi.mocked(state.setFiles).mock.calls.reduce<FileItem[]>((files, [change]) => (typeof change === 'function' ? change(files) : change), state.files)
    const pageFacts = { parent: { id: 'p-1', title: 'Handbuch' }, icon: null, editedAt: '2026-12-20T08:00:00.000Z', editedBy: 'Anna Berger' }
    act(() => result.current.handlers.onArranged('d1', pageFacts))
    expect(listed()).toEqual([expect.objectContaining({ id: 'd1', pageFacts, editedAt: pageFacts.editedAt }), file('d2')])
    expect(state.reloadQuietly).not.toHaveBeenCalled()
    act(() => result.current.handlers.onMoved('d2', 'f-1'))
    expect(listed()[1]).toMatchObject({ id: 'd2', folderId: 'f-1' })
    expect(state.reloadQuietly).toHaveBeenCalledTimes(1)
  })

  it('keeps a rename made while open after the file leaves the loaded level', () => {
    const held = file('d1')
    const { result, rerender } = renderHook(
      ({ files }: { files: FileItem[] }) => useFileWorkspacePreview({ copyItems, shelf, state: stateWith(files, []) }),
      { initialProps: { files: [held] } }
    )
    act(() => result.current.selectFile(held.id))
    rerender({ files: [{ ...held, displayName: 'New' }] })
    rerender({ files: [] })
    expect(shown()?.displayName).toBe('New')
  })

  it('applies an edit to an open search hit the listing does not hold, and drops what was said about its old name', () => {
    const hit = { ...file('in-subfolder'), revisionFacts: { revision: 'C', fileNameSaysIndex: 'B' } }
    const { result } = renderHook(() => useFileWorkspacePreview({ copyItems, shelf, state: stateWith([], [hit]) }))
    act(() => result.current.selectFile(hit.id))
    act(() => result.current.handlers.onRenamed(hit.id, 'Umbenannt'))
    expect(shown()?.displayName).toBe('Umbenannt')
    expect(shown()?.revisionFacts).toEqual({ revision: 'C' })
  })
})

describe('the project Ablage beside a chat that asks about a file', () => {
  const ablage = {
    source: 'project',
    projectId: 'p1',
    canManage: true,
    projectName: 'Haus am Hang',
    showModels: false,
  } as unknown as FileShelf
  const plan = file('plan')
  const spec = file('baubeschreibung')
  const asksAbout = (id: string) =>
    useChatStore.setState({ composerSubject: { resourceType: 'document', resourceId: id, filename: `${id}.pdf` } })
  const parkBesideChat = (held: FileItem) => {
    useFilePreviewStore.getState().open(held, 'peek')
    useFilePreviewStore.getState().hide()
  }

  afterEach(resetStores)

  it('keeps the chat asking about a file opened and closed here while the chat holds another one parked', () => {
    asksAbout(plan.id)
    parkBesideChat(spec)
    const { result } = renderHook(() => useFileWorkspacePreview({ copyItems, shelf: ablage, state: stateWith([plan, spec], []) }))

    act(() => result.current.selectFile(plan.id))
    expect(useFilePreviewStore.getState()).toMatchObject({ file: { id: plan.id }, mode: 'modal' })
    act(() => result.current.channel.close())

    expect(useChatStore.getState().composerSubject?.resourceId).toBe(plan.id)
  })

  it('shows the parked file’s tile at the place the agent pointed at', () => {
    const target = { fileId: plan.id, page: 3, passage: null, regions: null, key: 'k' }
    parkBesideChat(plan)
    useFilePreviewStore.getState().setViewerTarget(target)
    const { result } = renderHook(() => useFileWorkspacePreview({ copyItems, shelf: ablage, state: stateWith([plan], []) }))

    act(() => result.current.selectFile(plan.id))

    expect(useFilePreviewStore.getState()).toMatchObject({ mode: 'modal', hidden: false, viewerTarget: target })
  })

  it('drops a parked file and the chat’s subject once it is deleted here', () => {
    asksAbout(plan.id)
    parkBesideChat(plan)
    const { result } = renderHook(() => useFileWorkspacePreview({ copyItems, shelf: ablage, state: stateWith([plan], []) }))

    act(() => result.current.handlers.onDeleted(plan.id))

    expect(useFilePreviewStore.getState().file).toBeNull()
    expect(useChatStore.getState().composerSubject).toBeNull()
  })
})
