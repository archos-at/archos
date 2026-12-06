'use client'

import { useCallback, useMemo, useRef } from 'react'
import { useShelfLive, type ShelfChange } from '@/features/realtime/use-shelf-live'
import type { LiveShelf } from '@/lib/documents/shelf-live-events'
import type { FileShelf } from '../lib/file-shelf'
import { useDocumentMoves } from './use-document-moves'
import { useDocumentBinRun } from './use-document-bin-run'
import { useSelectionMoveRun } from './use-selection-move-run'
import { useCopyRun } from './use-copy-run'
import { itemOf, type SelectionKey } from '../lib/selection-key'
import { isInternalDragActive } from './use-document-drag'
import { useShelfUpload } from './use-shelf-upload'
import { useFolderAccess } from './use-folder-access'
import type { FileWorkspaceListing } from './use-file-workspace-listing'

export function useFileWorkspaceChanges({ shelf, state }: { shelf: FileShelf; state: FileWorkspaceListing }) {
  const { collectionName, selectedFolderId, files, setFiles, tree, reloadFiles, reloadQuietly, reloadSummary } = state
  const { folders } = tree
  const upload = shelf.useUpload({
    collectionName,
    folderId: selectedFolderId ?? undefined,
    onComplete: reloadQuietly,
  })
  const { isUploading, error } = upload

  const shelfUpload = useShelfUpload({
    shelf,
    upload,
    folders,
    foldersReady: !tree.isFirstLoad && !tree.error,
    foldersSettled: !tree.isFirstLoad,
    selectedFolderId,
    loadFolders: tree.load,
    loadFiles: reloadFiles,
    uploading: isUploading,
  })
  const { handleUpload, conflictPrompt } = shelfUpload

  const moves = useDocumentMoves(files, setFiles, folders, conflictPrompt.ask)
  const { moved: moveRow, dropInFolder: dropRowInFolder, isMoving } = moves

  const { load: loadTree, hide: hideFolders } = tree
  const runSettled = useCallback(() => {
    reloadQuietly()
    void loadTree()
    void reloadSummary()
  }, [reloadQuietly, loadTree, reloadSummary])
  const { binMany, isWorking: isBinning } = useDocumentBinRun(files, setFiles, runSettled, hideFolders)
  const { moveItems, isWorking: isMovingMany } = useSelectionMoveRun({
    files,
    setFiles,
    folders,
    moved: moveRow,
    askConflicts: conflictPrompt.ask,
    onSettled: runSettled,
  })
  const { copyItems, isWorking: isCopying } = useCopyRun({ files, folders, askConflicts: conflictPrompt.ask, onSettled: runSettled })

  const liveShelf = useMemo<LiveShelf>(
    () => (shelf.projectId ? { kind: 'project', projectId: shelf.projectId } : { kind: 'office_shelf' }),
    [shelf.projectId]
  )
  const { load: loadFolders } = tree
  const onShelfChanged = useCallback(
    (change: ShelfChange) => {
      reloadQuietly()
      if (change.folders) void loadFolders()
    },
    [reloadQuietly, loadFolders]
  )
  const fileDraggingRef = useRef(false)
  const folderMoving = tree.isMoving
  const holdLive = useCallback(
    () => isMoving() || isMovingMany() || isCopying() || isBinning() || folderMoving() || isInternalDragActive() || fileDraggingRef.current,
    [isMoving, isMovingMany, isCopying, isBinning, folderMoving]
  )
  useShelfLive(liveShelf, onShelfChanged, { holdWhile: holdLive })
  const moved = useCallback(
    (fileId: string, folderId: string | null) => {
      moveRow(fileId, folderId)
      void reloadSummary()
    },
    [moveRow, reloadSummary]
  )
  const { move: moveFolder } = tree
  const dropInFolder = useCallback(
    async (items: readonly SelectionKey[], folderId: string | null) => {
      const [only, ...more] = items.map(itemOf)
      if (only === undefined) return
      if (more.length > 0) await moveItems(items, folderId)
      else if (only.kind === 'folder') await moveFolder(only.id, folderId)
      else await dropRowInFolder(only.id, folderId)
      void reloadSummary()
    },
    [dropRowInFolder, moveItems, moveFolder, reloadSummary]
  )
  const access = useFolderAccess(shelf, folders, tree.rootAccess)
  const writableHere = access.mayWriteAt(selectedFolderId)
  return {
    upload,
    isUploading,
    error,
    moveItems,
    copyItems,
    binMany,
    moved,
    dropInFolder,
    shelfUpload,
    handleUpload,
    conflictPrompt,
    access,
    writableHere,
    fileDraggingRef,
  }
}

export type FileWorkspaceChanges = ReturnType<typeof useFileWorkspaceChanges>
