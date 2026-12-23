import type { BimModelSummary, BimNewerVersion, FiledState } from '@/lib/bim/types'

export interface BimModelHeaderView {
  id: string
  documentId: string
  projectId: string | null
  filename: string
  displayName: string | null
  status: 'pending' | 'extracting' | 'ready' | 'failed'
  schemaVersion: string | null
  elementCount: number
  errorMessage: string | null
  summary: BimModelSummary | null
  updatedAt: string
  filed?: FiledState | null
  extractedAt: string | null
  newerVersion: BimNewerVersion | null
}

export const isBeingRead = (model: Pick<BimModelHeaderView, 'status' | 'newerVersion'> | null): boolean =>
  model !== null && (model.status === 'pending' || model.status === 'extracting' || model.newerVersion === 'reading')
