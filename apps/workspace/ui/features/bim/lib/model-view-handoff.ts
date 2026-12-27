import type { BimModelView } from './model-link'

interface HandedView {
  view: BimModelView
  isFromAnswer: boolean
}

const waiting = new Map<string, HandedView>()
const listeners = new Set<(documentId: string) => void>()

/** A link can claim any verdict, so only an answer that opens the model itself hands its marks over as a judgement. */
export function handModelView(documentId: string, view: BimModelView, from: 'answer' | 'elsewhere' = 'elsewhere'): void {
  waiting.set(documentId, { view, isFromAnswer: from === 'answer' })
  for (const listener of listeners) listener(documentId)
}

export function onModelViewHanded(listener: (documentId: string) => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function readModelView(documentId: string | null): BimModelView {
  return (documentId && waiting.get(documentId)?.view) || {}
}

export const isHandedByAnswer = (documentId: string | null): boolean => documentId !== null && waiting.get(documentId)?.isFromAnswer === true

export function dropModelView(documentId: string | null): void {
  if (documentId) waiting.delete(documentId)
}
