import type { SignedInPerson } from '@/shared/session/who-is-signed-in'
import type { PhotosPutAway } from '../hooks/use-annotation-photos'
import type { DraftText } from '../hooks/use-draft-work'
import type { ReviewDraft } from './review-types'

export interface DraftPutAway {
  draft: ReviewDraft
  text: DraftText | null
  photos: PhotosPutAway
}

export interface DraftLeftOpen extends DraftPutAway {
  owner: SignedInPerson | null
  /** The request that was setting the draft when its document was left; it says whether it did. */
  sending: Promise<boolean> | null
}

/** Drafts whose document was left before they were set, by document: each stands there again when it opens. */
export const draftsLeftOpen = new Map<string, DraftLeftOpen>()
