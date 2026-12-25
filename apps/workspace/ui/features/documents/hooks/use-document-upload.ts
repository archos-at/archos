'use client'

import { useCallback } from 'react'
import { useDocumentsStore } from '../store'
import type { TrackedFile, TrackedFileStatus } from '../types'
import type { UseFileUploadOptions } from './file-upload-types'
import { useFileUpload, type UploadFilesOptions } from './use-file-upload'

export interface StoredUpload {
  documentId: string
  fileName: string
}

export interface DocumentUploadOptions extends UseFileUploadOptions {
  onStored?: (uploads: StoredUpload[]) => void
}

const NOT_STORED: ReadonlySet<TrackedFileStatus> = new Set<TrackedFileStatus>(['uploading', 'failed', 'canceled', 'held', 'deleting'])

export function storedSince(before: ReadonlySet<string>, tracked: readonly TrackedFile[]): StoredUpload[] {
  return tracked.flatMap((file) =>
    !before.has(file.id) && file.serverFileId && !NOT_STORED.has(file.status)
      ? [{ documentId: file.serverFileId, fileName: file.fileName }]
      : [],
  )
}

export function useDocumentUpload({ onStored, ...options }: DocumentUploadOptions) {
  const upload = useFileUpload(options)
  const { uploadFiles: uploadTracked } = upload
  const uploadFiles = useCallback(
    async (files: File[], uploadOptions?: UploadFilesOptions): Promise<number> => {
      const before = new Set(useDocumentsStore.getState().trackedFiles.map((file) => file.id))
      const taken = await uploadTracked(files, uploadOptions)
      const stored = storedSince(before, useDocumentsStore.getState().trackedFiles)
      if (stored.length > 0) onStored?.(stored)
      return taken
    },
    [uploadTracked, onStored],
  )
  return { ...upload, uploadFiles }
}
