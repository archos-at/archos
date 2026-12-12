import type { QuarantineVerdict } from '@/lib/upload-screening/quarantine'

export type DocumentFileStatus = 'uploading' | 'ingesting' | 'success' | 'failed'

export type ListedFileStatus = DocumentFileStatus | 'stored' | 'held'

export interface FileInfo {
  file_id: string
  file_name: string
  collection_name: string
  status: ListedFileStatus
  file_size?: number | null
  chunk_count: number
  uploaded_at?: string | null
  error_message?: string | null
  quarantine?: QuarantineVerdict | null
}
