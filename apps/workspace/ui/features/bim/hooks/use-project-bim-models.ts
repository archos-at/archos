'use client'

import { useMemo } from 'react'
import { useShelfLive } from '@/features/realtime/use-shelf-live'
import type { LiveShelf } from '@/lib/documents/shelf-live-events'
import type { AsyncState } from '../lib/async-request'
import { isBeingRead, type BimModelHeaderView } from '../lib/model-header'
import { useExtractionRead } from './use-extraction-read'

export const EXTRACTION_FALLBACK_POLL_MS = 60_000

const modelsOf = (body: { models: BimModelHeaderView[] }): BimModelHeaderView[] => body.models
const isExtracting = (models: BimModelHeaderView[]): boolean => models.some(isBeingRead)

/** `follow`: also hears of a new version of a model that is on screen, not only of one still being read. */
export function useProjectBimModels(projectId: string | null, { follow = false }: { follow?: boolean } = {}): AsyncState<BimModelHeaderView[]> & {
  reload: () => void
} {
  const read = useExtractionRead(
    projectId ? `/api/projects/${projectId}/bim/models?detail=full` : null,
    modelsOf,
    isExtracting,
    EXTRACTION_FALLBACK_POLL_MS
  )
  const shelf = useMemo<LiveShelf | null>(() => (projectId ? { kind: 'project', projectId } : null), [projectId])
  useShelfLive(shelf, read.reload, { enabled: follow || read.extracting })
  return read
}
