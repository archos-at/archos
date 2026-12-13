import type { BimModelView } from './model-link'

const waiting = new Map<string, BimModelView>()
const listeners = new Set<(documentId: string) => void>()

export function handModelView(documentId: string, view: BimModelView): void {
  waiting.set(documentId, view)
  for (const listener of listeners) listener(documentId)
}

export function onModelViewHanded(listener: (documentId: string) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function readModelView(documentId: string | null): BimModelView {
  return (documentId && waiting.get(documentId)) || {}
}

export function dropModelView(documentId: string | null): void {
  if (documentId) waiting.delete(documentId)
}
