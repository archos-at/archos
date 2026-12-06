import type { ReviewView } from '@/lib/drawing-reviews/wire'
import type { ReviewRound } from './use-review-round'

const refused = () => Promise.reject(new Error('no review round in this fixture'))

/** A sheet with no review round, or one given: what a hand-built review in a spec carries. */
export function roundOf(review: ReviewView | null = null, previousVisitAt: string | null = null): ReviewRound {
  return {
    loaded: true,
    review,
    open: review !== null && review.closedAt === null,
    previousVisitAt,
    reload: () => Promise.resolve(),
    start: refused,
    change: refused,
    close: refused,
    respond: refused,
    send: refused,
    note: refused,
    remind: refused,
  }
}
