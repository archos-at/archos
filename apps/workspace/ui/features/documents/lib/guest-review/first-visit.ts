import type { AnnotationView } from '@/lib/annotations/types'
import { holderOf } from '@/lib/drawing-reviews/holder'

const asRecord = (annotation: AnnotationView) => ({ ...annotation, sentAt: annotation.sentAt ? new Date(annotation.sentAt) : null })

/** The first item, by number, that waits on this person: what a guest's first visit opens (v10). */
export function firstWaitingOn(annotations: readonly AnnotationView[], me: string | null): AnnotationView | null {
  if (!me) return null
  return [...annotations].sort((a, b) => a.number - b.number).find((annotation) => holderOf(asRecord(annotation)) === me) ?? null
}

const OPENED_KEY = (reviewId: string) => `review.guestOpened.${reviewId}`

/** Whether this browser already opened the guest's first item of this round. Storage may be off: then it opens each time. */
export function firstItemOpened(reviewId: string, storage: Pick<Storage, 'getItem'> | null = safeStorage()): boolean {
  try {
    return storage?.getItem(OPENED_KEY(reviewId)) === '1'
  } catch {
    return false
  }
}

export function rememberFirstItemOpened(reviewId: string, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(OPENED_KEY(reviewId), '1')
  } catch {
    return
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}
