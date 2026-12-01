import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@/test-utils'
import type { FileItem } from '../file-types'
import type { FileShelf } from '../lib/file-shelf'
import type { FileWorkspaceListing } from './use-file-workspace-listing'
import { useFileWorkspacePreview } from './use-file-workspace-preview'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/office-shelf',
  useSearchParams: () => new URLSearchParams(''),
}))

const file = (id: string): FileItem => ({ id, filename: `${id}.pdf`, folderId: null }) as FileItem

const shelf = { source: 'office', preview: { kind: 'dialog' }, showModels: false } as unknown as FileShelf

function stateWith(files: FileItem[], hits: FileItem[]): FileWorkspaceListing {
  return {
    files,
    setFiles: vi.fn(),
    reloadSummary: vi.fn(),
    pagedView: false,
    linked: { settled: true },
    listing: { complete: true },
    search: { semantic: { hits } },
  } as unknown as FileWorkspaceListing
}

describe('opening a file from the shelf (useFileWorkspacePreview)', () => {
  it('opens a search hit that lives in a folder the listing has not loaded', () => {
    const hit = file('in-subfolder')
    const { result } = renderHook(() => useFileWorkspacePreview({ shelf, state: stateWith([file('at-root')], [hit]) }))
    act(() => result.current.selectFile(hit.id))
    expect(result.current.channel.dialogFile?.id).toBe(hit.id)
  })

  it('keeps an open file open when it leaves the loaded level, and closes it once deleted', () => {
    const held = file('d1')
    const { result, rerender } = renderHook(
      ({ files }: { files: FileItem[] }) => useFileWorkspacePreview({ shelf, state: stateWith(files, []) }),
      { initialProps: { files: [held] } }
    )
    act(() => result.current.selectFile(held.id))
    rerender({ files: [] })
    expect(result.current.channel.dialogFile?.id).toBe(held.id)
    act(() => result.current.handlers.onDeleted(held.id))
    expect(result.current.channel.dialogFile).toBeNull()
  })

  it('keeps a rename made while open after the file leaves the loaded level', () => {
    const held = file('d1')
    const { result, rerender } = renderHook(
      ({ files }: { files: FileItem[] }) => useFileWorkspacePreview({ shelf, state: stateWith(files, []) }),
      { initialProps: { files: [held] } }
    )
    act(() => result.current.selectFile(held.id))
    rerender({ files: [{ ...held, displayName: 'New' }] })
    rerender({ files: [] })
    expect(result.current.channel.dialogFile?.displayName).toBe('New')
  })

  it('applies an edit to an open search hit the listing does not hold', () => {
    const hit = file('in-subfolder')
    const { result } = renderHook(() => useFileWorkspacePreview({ shelf, state: stateWith([], [hit]) }))
    act(() => result.current.selectFile(hit.id))
    act(() => result.current.handlers.onRenamed(hit.id, 'Umbenannt'))
    expect(result.current.channel.dialogFile?.displayName).toBe('Umbenannt')
  })
})
