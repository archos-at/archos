import type { PageOpening } from '@/lib/pages/opening-wire'

type Listener = () => void

const known = new Map<string, PageOpening>()
const listeners = new Map<string, Set<Listener>>()

export const knownOpening = (documentId: string): PageOpening | null => known.get(documentId) ?? null

export async function readOpening(documentId: string, signal: AbortSignal): Promise<PageOpening | null> {
  const response = await fetch(`/api/documents/${encodeURIComponent(documentId)}/thumbnail`, { signal })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`thumbnail ${response.status}`)
  const { opening } = (await response.json()) as { opening?: PageOpening }
  if (!opening) return null
  known.set(documentId, opening)
  return opening
}

/** The page was written in here, so every picture of it on screen is drawn again. */
export function openingChanged(documentId: string): void {
  for (const listener of [...(listeners.get(documentId) ?? [])]) listener()
}

export function onOpeningChanged(documentId: string, listener: Listener): () => void {
  const listening = listeners.get(documentId) ?? new Set()
  listeners.set(documentId, listening.add(listener))
  return () => {
    listening.delete(listener)
    if (listening.size === 0) listeners.delete(documentId)
  }
}
