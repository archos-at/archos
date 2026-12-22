'use client'

import { useCallback, useEffect, useMemo } from 'react'
import { useFolderTree } from '@/features/documents/hooks/use-folder-tree'
import { useProjectDocuments } from '@/features/documents/hooks/use-project-documents'
import { useShelfUpload } from '@/features/documents/hooks/use-shelf-upload'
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
  const upload = useProjectDocuments({ projectId, collectionName, onComplete: onSettled })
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
    foldersReady: !tree.isLoading && !tree.error,
    selectedFolderId: null,
    loadFolders: tree.load,
    loadFiles: reloadNothing,
  })
  const { handleUpload } = shelfUpload

  const foldersReady = !tree.isLoading && !tree.error
  useEffect(() => {
    if (!dropKey || !foldersReady) return
    const dropped = takeDroppedFiles(dropKey)
    if (dropped.length > 0) handleUpload(dropped)
  }, [dropKey, foldersReady, handleUpload])

  const send = useCallback(
    (files: File[], info?: DropInfo) => {
      if (files.length > 0 || info) handleUpload(files, { info })
    },
    [handleUpload]
  )

  return { send, shelfUpload, upload }
}

export type IntakeUploads = ReturnType<typeof useIntakeUpload>
