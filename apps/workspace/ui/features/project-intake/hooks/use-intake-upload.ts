'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useDocumentUpload } from '@/features/documents'
import { useFolderTree } from '@/features/documents/hooks/use-folder-tree'
import { useShelfUpload } from '@/features/documents/hooks/use-shelf-upload'
import { isFolderUpload } from '@/features/documents/lib/folder-upload-plan'
import { takeDroppedFiles } from '@/features/documents/lib/dropped-file-handover'
import type { DropInfo } from '@/features/documents/hooks/use-file-drag-drop'
import { projectEndpoints } from '@/features/documents/lib/file-shelf'
import { createDocumentNameProbeClient } from '@/lib/documents/name-probe-client'

export interface UseIntakeUploadOptions {
  projectId: string
  collectionName: string
  dropKey: string | null
  onSettled: () => void
}

const noop = (): void => undefined
const reloadNothing = (): Promise<void> => Promise.resolve()

export function useIntakeUpload({ projectId, collectionName, dropKey, onSettled }: UseIntakeUploadOptions) {
  const probe = useMemo(() => createDocumentNameProbeClient(), [])
  const endpoints = useMemo(() => projectEndpoints(projectId), [projectId])
  const upload = useDocumentUpload({ projectId, collectionName, onComplete: onSettled })
  const tree = useFolderTree({
    foldersUrl: endpoints.folders,
    selectedFolderId: null,
    onSelectFolder: noop,
    reloadFiles: reloadNothing,
  })
  const shelfUpload = useShelfUpload({
    shelf: {
      endpoints,
      projectId,
      handoverKey: projectId,
      probeNames: (names) => probe.project(projectId, names),
      probeRevisions: (names, landsIn) => probe.projectRevisions(projectId, names, landsIn),
    },
    upload,
    folders: tree.folders,
    foldersReady: !tree.isFirstLoad && !tree.error,
    foldersSettled: !tree.isFirstLoad,
    selectedFolderId: null,
    loadFolders: tree.load,
    loadFiles: reloadNothing,
    folderReviewed: true,
  })
  const { handleUpload } = shelfUpload

  /** The folder dropped while the project was created: chosen from first, not sent as it is. */
  const [droppedFolder, setDroppedFolder] = useState<File[] | null>(null)
  const foldersSettled = !tree.isFirstLoad
  useEffect(() => {
    if (!dropKey || !foldersSettled) return
    const dropped = takeDroppedFiles(dropKey)
    if (isFolderUpload(dropped)) setDroppedFolder(dropped)
    else if (dropped.length > 0) handleUpload(dropped)
  }, [dropKey, foldersSettled, handleUpload])

  const send = useCallback(
    (files: File[], info?: DropInfo) => {
      if (files.length > 0 || info) handleUpload(files, { info })
    },
    [handleUpload]
  )

  return { send, shelfUpload, upload, droppedFolder }
}
