import type { NameMatch } from '@/lib/upload-screening/name-screen'
import type { UploadScreeningPolicy } from '@/lib/upload-screening/policy'
import type { TrackedFile } from '../types'
import type { NameConflict } from '@/lib/documents/name-conflict-wire'
import type { HeldUploadBatch } from '../lib/upload-batch'

export type NameConflictHandler = (
  conflicts: ReadonlyArray<{ file: File; conflict: NameConflict }>,
  held: HeldUploadBatch | null,
  sent: UploadFilesOptions
) => void
import type { SentConflictChoice } from '../lib/name-conflict'
import type { UploadRefusal, ValidationContext } from '../validation'

export interface UseFileUploadOptions {
  collectionName?: string
  projectId?: string
  folderId?: string
  officeShelf?: boolean
  personalShelf?: string
  asNorm?: boolean
  conversationProjectId?: string | null
  onComplete?: () => void
  onError?: (error: Error) => void
}

export interface UploadFilesOptions {
  collectionOverride?: string
  folderIdFor?: (file: File) => string | null | undefined
  folderPathFor?: (file: File) => string | null | undefined
  screeningReleased?: (file: File) => boolean
  mailReleased?: (file: File) => boolean
  revisionOf?: (file: File) => string | null | undefined
  onConflict?: (file: File) => SentConflictChoice | null | undefined
  onNameConflicts?: NameConflictHandler
  continueBatch?: HeldUploadBatch
  excludedByScreening?: ReadonlyArray<readonly NameMatch[]>
  screeningPolicy?: UploadScreeningPolicy
}

export interface UseFileUploadReturn {
  uploadFiles: (files: File[], options?: UploadFilesOptions) => Promise<number>
  cancelUpload: () => void
  cancelFile: (fileId: string) => void
  dismissFiles: (fileIds: string[]) => void
  deleteFile: (fileId: string) => Promise<void>
  retryFile: (fileId: string) => Promise<void>
  trackedFiles: TrackedFile[]
  sessionFiles: TrackedFile[]
  validationContext: ValidationContext
  refusalOf: (file: File) => UploadRefusal | null
  isUploading: boolean
  isPolling: boolean
  error: string | null
  clearError: () => void
}
