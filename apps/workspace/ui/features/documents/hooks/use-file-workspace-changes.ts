'use client'

import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useShelfLive, type ShelfChange } from '@/features/realtime/use-shelf-live'
import { liveShelfOf, type FileShelf } from '../lib/file-shelf'
import { onDocumentsRestored } from '../lib/restored-documents'
import { useDocumentMoves } from './use-document-moves'
import { useDocumentBinRun } from './use-document-bin-run'
import { useSelectionMoveRun } from './use-selection-move-run'
import { useCopyRun } from './use-copy-run'
import { itemOf, type SelectionKey } from '../lib/selection-key'
import { isInternalDragActive } from './use-document-drag'
import { useShelfUpload } from './use-shelf-upload'
import { usePageImport } from '../page-import/hooks/use-page-import'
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

  const { load: loadTree, hide: hideFolders } = tree
  const runSettled = useCallback(() => {
    reloadQuietly()
    void loadTree()
    void reloadSummary()
  }, [reloadQuietly, loadTree, reloadSummary])
  useEffect(() => onDocumentsRestored(runSettled), [runSettled])

  const pageImport = usePageImport({ shelf, folders, refusalOf: upload.refusalOf, onImported: runSettled })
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
    takePageExport: pageImport.offer,
    importingPages: pageImport.open,
  })
  const { handleUpload, conflictPrompt } = shelfUpload

  const moves = useDocumentMoves(files, setFiles, folders, conflictPrompt.ask)
  const { moved: moveRow, dropInFolder: dropRowInFolder, isMoving } = moves

  const { binMany, isWorking: isBinning } = useDocumentBinRun(files, setFiles, runSettled, hideFolders)
  const { moveItems, isWorking: isMovingMany } = useSelectionMoveRun({
    files,
    setFiles,
    folders,
    moved: moveRow,
    askConflicts: conflictPrompt.ask,
    onSettled: runSettled,
  })
  const { copyItems, moveToPlace } = useCopyRun({ files, folders, askConflicts: conflictPrompt.ask, onSettled: runSettled })

  const { source, projectId, currentUserId } = shelf
  const liveShelf = useMemo(() => liveShelfOf({ source, projectId, currentUserId }), [source, projectId, currentUserId])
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
    () => isMoving() || isMovingMany() || isBinning() || folderMoving() || isInternalDragActive() || fileDraggingRef.current,
    [isMoving, isMovingMany, isBinning, folderMoving]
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
    moveToPlace,
    binMany,
    moved,
    dropInFolder,
    shelfUpload,
    pageImport,
    handleUpload,
    conflictPrompt,
    access,
    writableHere,
    fileDraggingRef,
  }
}

export type FileWorkspaceChanges = ReturnType<typeof useFileWorkspaceChanges>
