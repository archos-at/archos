import { AWAITING_DECLARATION, documentReadFamily, type DocumentReadFamily } from '@/lib/documents/document-status'
import type { TrackedFileStatus } from './types'
import type { FileSourceStatus } from '@/features/layout/components/FileSourceCard'

const TRACKED_STATUS_OF_FAMILY: Record<DocumentReadFamily, TrackedFileStatus> = {
  readable: 'success',
  reading: 'ingesting',
  failed: 'failed',
  held: 'held',
  unindexed: 'stored',
}

export const trackedStatusOfRow = (status: string): TrackedFileStatus =>
  status === AWAITING_DECLARATION ? 'ingesting' : TRACKED_STATUS_OF_FAMILY[documentReadFamily(status)]

export const mapUploadResponseStatus = (status: string | null | undefined, unchanged = false): TrackedFileStatus =>
  status ? trackedStatusOfRow(status) : unchanged ? 'success' : 'ingesting'

export const mapToDisplayStatus = (status: TrackedFileStatus): FileSourceStatus => {
  switch (status) {
    case 'uploading':
      return 'uploading'
    case 'ingesting':
      return 'ingesting'
    case 'success':
      return 'available'
    case 'stored':
      return 'stored'
    case 'failed':
      return 'error'
    case 'held':
      return 'held'
    case 'deleting':
      return 'deleting'
    case 'canceled':
      return 'canceled'
    default: {
      status satisfies never
      return 'uploading'
    }
  }
}

export const normalizeFileName = (backendFileName: string): string => {
  const match = backendFileName.match(/^tmp_[a-z0-9]+_(.+)$/i)
  if (match) {
    return match[1]
  }
  return backendFileName
}
