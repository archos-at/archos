import type { BimModelView } from './model-link'

const waiting = new Map<string, BimModelView>()

export function handModelView(documentId: string, view: BimModelView): void {
  waiting.set(documentId, view)
}

export function readModelView(documentId: string | null): BimModelView {
  return (documentId && waiting.get(documentId)) || {}
}

export function dropModelView(documentId: string | null): void {
  if (documentId) waiting.delete(documentId)
}
