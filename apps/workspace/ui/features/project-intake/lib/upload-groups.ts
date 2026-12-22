import { uploadPhase } from '@/features/documents/lib/upload-progress'
import type { TrackedFile } from '@/features/documents/types'

export interface UploadGroups {
  arrived: TrackedFile[]
  running: TrackedFile[]
  waiting: TrackedFile[]
  failed: TrackedFile[]
}

export function uploadGroups(files: readonly TrackedFile[]): UploadGroups {
  const groups: UploadGroups = { arrived: [], running: [], waiting: [], failed: [] }
  for (const file of files) {
    const phase = uploadPhase(file)
    if (phase === 'canceled') continue
    if (phase === 'failed') groups.failed.push(file)
    else if (phase === 'uploading') groups.running.push(file)
    else if (phase === 'queued') groups.waiting.push(file)
    else groups.arrived.push(file)
  }
  return groups
}

export function arrivedUploads(files: readonly TrackedFile[]): { arrived: number; failed: number; total: number } {
  const { arrived, running, waiting, failed } = uploadGroups(files)
  return { arrived: arrived.length, failed: failed.length, total: arrived.length + running.length + waiting.length + failed.length }
}
