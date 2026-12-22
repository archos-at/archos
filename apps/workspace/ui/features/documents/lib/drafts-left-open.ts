import type { PhotosPutAway } from '../hooks/use-annotation-photos'
import type { DraftText } from '../hooks/use-draft-work'
import type { ReviewDraft } from './review-types'

export interface DraftPutAway {
  draft: ReviewDraft
  text: DraftText | null
  photos: PhotosPutAway
}

/** Drafts whose document was left before they were set, by document: each stands there again when it opens. */
export const draftsLeftOpen = new Map<string, DraftPutAway>()
