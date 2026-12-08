import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { projectShelf } from './shelf'
import { uploadToShelf, type UploadConflictPolicy, type UploadDocumentResult } from './shelf-upload'
import type { DocumentTypeTag } from './tag-vocabulary'
import type { OlderRevisionChoice } from './sheet-revisions-wire'
import type { MailOriginIngestFacts, MailThreadIngestFacts } from '@/lib/mail-thread/ingest-facts'
import type { FilesPriority } from '@/lib/files-contract.generated'

export interface UploadDocumentInput {
  projectId: string
  folderId: string | null
  file: File
  originPath?: string | null
  screeningRelease?: boolean
  uploadBatchId?: string | null
  revisionOf?: string | null
  priority?: FilesPriority
  documentType?: DocumentTypeTag
  mailThread?: MailThreadIngestFacts
  mailOrigin?: MailOriginIngestFacts
  originConversationId?: string | null
  onConflict: UploadConflictPolicy
  olderRevision?: OlderRevisionChoice
}

export type { UploadDocumentResult }

export function uploadDocument(
  session: AuthorizedSession,
  input: UploadDocumentInput,
  request: Request
): Promise<UploadDocumentResult> {
  return uploadToShelf(session, projectShelf(input.projectId), input, request)
}
