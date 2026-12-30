import type { DocumentFileStatus, FileInfo } from '@/adapters/api/documents-schemas'
import type { FileItem } from './components/project-file-workspace'
import type { InFlight } from '@/lib/documents/in-flight'
import type { QuarantineVerdict } from '@/lib/upload-screening/quarantine'
import type { OtherProject } from '@/lib/projects/belongs-elsewhere-types'
import type { SentConflictChoice } from './lib/name-conflict'

export type { DocumentFileStatus, FileInfo } from '@/adapters/api/documents-schemas'

export interface UploadIntent {
  folderId: string | null
  folderPath: string | null
  screeningReleased: boolean
  mailReleased?: true
  revisionOf?: string | null
  onConflict?: SentConflictChoice | null
}

export type TrackedFileStatus = DocumentFileStatus | 'canceled' | 'held' | 'stored'

export interface TrackedFile {
  id: string
  file?: File
  uploadIntent?: UploadIntent
  fileName: string
  fileSize: number
  status: TrackedFileStatus
  progress: number
  bytesUploaded?: number
  uploadStartedAt?: number
  errorMessage?: string | null
  quarantine?: QuarantineVerdict | null
  retryable?: false
  replacesHeld?: { documentId: string | null; ownUpload: boolean }
  serverFileId?: string
  inFlight?: InFlight | null
  unchanged?: boolean
  collectionName?: string
  uploadedAt?: string | null
  mayBelongTo?: OtherProject
}

export function mayRetryUpload(file: Pick<TrackedFile, 'status' | 'retryable'>): boolean {
  return file.status !== 'held' && file.retryable !== false
}

const SHOWN_STATUS: Record<TrackedFileStatus, string> = {
  uploading: 'uploading',
  ingesting: 'ingesting',
  success: 'completed',
  failed: 'failed',
  canceled: 'cancelled',
  held: 'quarantined',
  stored: 'stored',
}

export function trackedFileToFileItem(file: TrackedFile): FileItem {
  return {
    id: file.serverFileId ?? file.id,
    filename: file.fileName,
    displayName: null,
    fileSize: file.fileSize ?? null,
    contentType: null,
    status: SHOWN_STATUS[file.status],
    folderId: null,
    createdAt: file.uploadedAt ?? new Date().toISOString(),
    errorMessage: file.errorMessage ?? null,
    quarantine: file.quarantine ?? null,
    summary: null,
    pageCount: null,
    chunkCount: null,
    contentTypes: null,
    tags: null,
    topics: null,
    capture: null,
  }
}

export interface DocumentsState {
  currentCollectionName: string | null
  trackedFiles: TrackedFile[]
  isUploading: boolean
  isPolling: boolean
  isLoadingFiles: boolean
  loadedSessionId: string | null
  recentlyDeletedIds: Set<string>
  error: string | null
  nameStopped: { count: number; uploadAnyway: () => void } | null
}

export interface DocumentsActions {
  setCurrentCollection: (name: string | null) => void

  addTrackedFile: (file: TrackedFile) => void
  updateTrackedFile: (id: string, updates: Partial<TrackedFile>) => void
  setUploadProgress: (id: string, bytesUploaded: number) => void
  removeTrackedFile: (id: string) => void
  dismissTrackedFiles: (ids: string[]) => void
  unmarkRecentlyDeleted: (file: TrackedFile) => void
  removeRecentlyDeletedIds: (ids: string[]) => void
  clearFilesForCollection: (collectionName: string) => void

  setUploading: (loading: boolean) => void
  setPolling: (polling: boolean) => void
  setLoadingFiles: (loading: boolean) => void

  setError: (error: string | null) => void
  clearError: () => void
  setNameStopped: (stopped: DocumentsState['nameStopped']) => void

  setFilesFromServer: (collectionName: string, files: FileInfo[]) => void
}

export type DocumentsStore = DocumentsState & DocumentsActions
