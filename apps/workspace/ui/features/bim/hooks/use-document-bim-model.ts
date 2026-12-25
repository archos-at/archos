'use client'

import type { AsyncState } from '../lib/async-request'
import type { BimModelHeaderView } from '../lib/model-header'
import { isBeingExtracted, useExtractionRead } from './use-extraction-read'

export const EXTRACTION_POLL_MS = 4_000

const modelOf = (body: { model: BimModelHeaderView | null }): BimModelHeaderView | null => body.model
const isExtracting = (model: BimModelHeaderView | null): boolean => model !== null && isBeingExtracted(model)

export function useDocumentBimModel(documentId: string | null): AsyncState<BimModelHeaderView | null> & {
  reload: () => void
} {
  return useExtractionRead(
    documentId ? `/api/documents/${documentId}/model` : null,
    modelOf,
    isExtracting,
    EXTRACTION_POLL_MS
  )
}
