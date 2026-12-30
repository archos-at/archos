import type { NameMatch } from '@/lib/upload-screening/name-screen'
import { xhrUpload, XhrUploadError } from '@/lib/http/xhr-upload'
import { isFiledMail } from '@/shared/config/project-formats'
import { fileExtensionLabel } from '../document-kind'
import type { DocumentsActions, TrackedFile } from '../types'
import { mapUploadResponseStatus } from '../utils'
import { shouldEmitProgress } from './upload-progress'
import { sendWaitingOutRateLimit } from './upload-queue'
import { isUploadDiscarded } from './running-uploads'
import { mayRetryRefusal, uploadRefusalOf } from './upload-refusal'
import { UploadFailureSentence, uploadFailureSentence, type UploadFailureCopy } from './upload-failure'
import type { OtherProject } from '@/lib/projects/belongs-elsewhere-types'
import type { NameConflict } from '@/lib/documents/name-conflict-wire'
import type { SentConflictChoice } from './name-conflict'

interface UploadDocumentResponse {
  documentId?: string
  status?: string
  unchanged?: boolean
  replaced?: boolean
  mayBelongTo?: OtherProject
}

interface UploadEntry {
  file: File
  tracked: TrackedFile
  controller: AbortController
}


export type UploadShelf = 'project' | 'office_shelf' | 'personal' | 'session'
export interface UploadOutcome {
  unchangedCount: number
  uploadedTypes: string[]
  serverStopped: Array<{ file: File; matches: NameMatch[] }>
  heldReplaced: string[]
  nameConflicts: Array<{ file: File; conflict: NameConflict }>
}

export interface UploadTrackedFileContext
  extends Pick<
    DocumentsActions,
    'updateTrackedFile' | 'setUploadProgress' | 'removeRecentlyDeletedIds' | 'dismissTrackedFiles'
  > {
  shelf: UploadShelf
  uploadUrl: string
  targetCollection: string
  projectId: string | undefined
  conversationProjectId: string | null | undefined
  batchId: string | null
  resolvedFolderId: (file: File) => string | null
  revisionOfFile: (file: File) => string | null
  onConflictOf: (file: File) => SentConflictChoice | null
  asksAboutConflicts: boolean
  asNorm?: boolean
  screeningReleased: (file: File) => boolean | undefined
  mailReleased?: (file: File) => boolean | undefined
  failureCopy: UploadFailureCopy
  outcome: UploadOutcome
  deleteStored: (file: TrackedFile, documentId: string) => Promise<void>
}

export const isAbort = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError'

export async function uploadTrackedFile(
  { file, tracked, controller }: UploadEntry,
  {
    shelf,
    uploadUrl,
    targetCollection,
    projectId,
    conversationProjectId,
    batchId,
    resolvedFolderId,
    revisionOfFile,
    onConflictOf,
    asksAboutConflicts,
    asNorm = false,
    screeningReleased,
    mailReleased,
    failureCopy,
    outcome,
    updateTrackedFile,
    setUploadProgress,
    removeRecentlyDeletedIds,
    dismissTrackedFiles,
    deleteStored,
  }: UploadTrackedFileContext
): Promise<boolean> {
  if (controller.signal.aborted) {
    updateTrackedFile(tracked.id, { status: 'canceled' })
    return false
  }
  updateTrackedFile(tracked.id, { uploadStartedAt: Date.now() })

  const formData = new FormData()
  if (shelf === 'session') {
    formData.append('conversationId', targetCollection)
    if (conversationProjectId) formData.append('projectId', conversationProjectId)
  }
  if (projectId) formData.append('projectId', projectId)
  if (shelf === 'office_shelf' || shelf === 'personal') formData.append('scope', shelf)
  if (shelf === 'office_shelf' && asNorm) formData.append('asNorm', 'true')
  if (shelf !== 'session') {
    const resolved = resolvedFolderId(file)
    if (resolved) formData.append('folderId', resolved)
  }
  formData.append('file', file)
  if (screeningReleased(file)) formData.append('screeningRelease', 'name')
  if (shelf === 'project' && isFiledMail(file.name) && mailReleased?.(file)) formData.append('mailRelease', 'project')
  const revisionOf = shelf === 'session' ? null : revisionOfFile(file)
  if (revisionOf) formData.append('revisionOf', revisionOf)
  const onConflict = shelf === 'session' ? null : onConflictOf(file)
  if (onConflict) formData.append('onConflict', onConflict)
  if (batchId) formData.append('uploadBatchId', batchId)
  if (file.webkitRelativePath) {
    formData.append('originPath', file.webkitRelativePath)
  }

  let lastEmitted = 0
  try {
    const responseText = await sendWaitingOutRateLimit(
      () =>
        xhrUpload({
          url: uploadUrl,
          body: formData,
          signal: controller.signal,
          onProgress: (loaded, total) => {
            const bytes = total > 0 ? Math.min(file.size, Math.round((loaded / total) * file.size)) : 0
            if (!shouldEmitProgress(lastEmitted, bytes, file.size)) return
            lastEmitted = bytes
            setUploadProgress(tracked.id, bytes)
          },
        }),
      (error) => (error instanceof XhrUploadError && error.status === 429 ? error.retryAfterSeconds ?? 1 : null),
      controller.signal
    )

    const result = JSON.parse(responseText) as UploadDocumentResponse
    if (result.unchanged) outcome.unchangedCount += 1
    const stored: Partial<TrackedFile> = {
      status: mapUploadResponseStatus(result.status, result.unchanged === true),
      serverFileId: result.documentId,
      ...(result.unchanged ? { unchanged: true } : {}),
      ...(result.mayBelongTo ? { mayBelongTo: result.mayBelongTo } : {}),
      bytesUploaded: file.size,
    }
    if (isUploadDiscarded(tracked.id)) {
      const heldBefore = result.unchanged || result.replaced
      if (result.documentId && !heldBefore) await deleteStored({ ...tracked, ...stored }, result.documentId)
      return false
    }
    if (result.documentId) removeRecentlyDeletedIds([result.documentId])
    updateTrackedFile(tracked.id, stored)
    outcome.uploadedTypes.push(fileExtensionLabel(file.name).toLowerCase() || 'unknown')
    return result.unchanged !== true
  } catch (err) {
    if (isUploadDiscarded(tracked.id)) return false
    if (isAbort(err)) {
      updateTrackedFile(tracked.id, { status: 'canceled' })
      return false
    }
    const refusal = uploadRefusalOf(err)
    if (refusal?.kind === 'held-replace') {
      const sentence = failureCopy.heldReplace(file.name)
      updateTrackedFile(tracked.id, {
        status: 'held',
        errorMessage: sentence,
        retryable: false,
        replacesHeld: { documentId: refusal.documentId, ownUpload: refusal.ownUpload },
      })
      outcome.heldReplaced.push(sentence)
      return false
    }
    if (refusal?.kind === 'name-conflict' && asksAboutConflicts) {
      dismissTrackedFiles([tracked.id])
      outcome.nameConflicts.push({ file, conflict: refusal.conflict })
      return false
    }
    if (refusal?.kind === 'name-stop') {
      dismissTrackedFiles([tracked.id])
      outcome.serverStopped.push({ file, matches: refusal.matches })
      return false
    }
    const message = uploadFailureSentence(err, failureCopy, file.name)
    updateTrackedFile(tracked.id, {
      status: 'failed',
      errorMessage: message,
      ...(mayRetryRefusal(refusal) ? {} : { retryable: false as const }),
    })
    console.warn('[upload] %s was not uploaded:', file.name, err)
    throw new UploadFailureSentence(message, { cause: err })
  }
}
