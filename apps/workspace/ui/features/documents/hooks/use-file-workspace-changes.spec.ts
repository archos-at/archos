import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const useShelfLive = vi.hoisted(() => vi.fn())
vi.mock('@/features/realtime/use-shelf-live', () => ({ useShelfLive }))
vi.mock('./use-document-moves', () => ({ useDocumentMoves: () => ({ moved: vi.fn(), dropInFolder: vi.fn(), isMoving: vi.fn() }) }))
vi.mock('./use-document-bin-run', () => ({ useDocumentBinRun: () => ({ binMany: vi.fn(), isWorking: vi.fn() }) }))
vi.mock('./use-selection-move-run', () => ({ useSelectionMoveRun: () => ({ moveItems: vi.fn(), isWorking: vi.fn() }) }))
vi.mock('./use-copy-run', () => ({ useCopyRun: () => ({ copyItems: vi.fn() }) }))
vi.mock('./use-shelf-upload', () => ({ useShelfUpload: () => ({ handleUpload: vi.fn(), conflictPrompt: { ask: vi.fn() } }) }))
vi.mock('./use-folder-access', () => ({ useFolderAccess: () => ({ mayWriteAt: () => true }) }))

import type { FileShelf } from '../lib/file-shelf'
import { documentsRestored } from '../lib/restored-documents'
import { useFileWorkspaceChanges } from './use-file-workspace-changes'
import type { FileWorkspaceListing } from './use-file-workspace-listing'

const state = { files: [], tree: { folders: [] } } as unknown as FileWorkspaceListing

const listensTo = (shelf: Pick<FileShelf, 'source' | 'projectId' | 'currentUserId'>) => {
  const whole = { ...shelf, useUpload: () => ({ isUploading: false, error: null }) } as unknown as FileShelf
  renderHook(() => useFileWorkspaceChanges({ shelf: whole, state }))
  return useShelfLive.mock.lastCall?.[0]
}

beforeEach(() => useShelfLive.mockClear())

describe('the live channel a file area listens to', () => {
  it('is its own shelf’s, so Meine Ablage follows its own changes and not the Bürobibliothek’s', () => {
    expect(listensTo({ source: 'personal', projectId: null, currentUserId: 'user_anna' })).toEqual({ kind: 'personal', userId: 'user_anna' })
    expect(listensTo({ source: 'project', projectId: 'proj-1', currentUserId: 'user_anna' })).toEqual({ kind: 'project', projectId: 'proj-1' })
    expect(listensTo({ source: 'office', projectId: null, currentUserId: 'user_anna' })).toEqual({ kind: 'office_shelf' })
  })
})

describe('a file that came back from the bin', () => {
  it('makes the list, its folders and its counts be read again', () => {
    const [reloadQuietly, load, reloadSummary] = [vi.fn(), vi.fn(), vi.fn()]
    const shelf = { source: 'project', projectId: 'proj-1', currentUserId: 'user_anna', useUpload: () => ({ isUploading: false, error: null }) } as unknown as FileShelf
    const listing = { files: [], tree: { folders: [], load }, reloadQuietly, reloadSummary } as unknown as FileWorkspaceListing
    renderHook(() => useFileWorkspaceChanges({ shelf, state: listing }))
    documentsRestored()
    for (const read of [reloadQuietly, load, reloadSummary]) expect(read).toHaveBeenCalledTimes(1)
  })
})
