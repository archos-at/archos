import type { CompareRegion } from './revision-compare-types'

export interface RevisionCompareRequest {
  older: { id: string; filename: string }
  newer: { id: string; filename: string }
  overlays: CompareRegion[]
  page: number
}

type Listener = (request: RevisionCompareRequest) => void

const listeners = new Set<Listener>()

/** A surface outside the documents feature (a chat card) asks the app's compare host to open; false when none is mounted. */
export function requestRevisionCompare(request: RevisionCompareRequest): boolean {
  for (const listener of listeners) listener(request)
  return listeners.size > 0
}

export function onRevisionCompareRequest(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
