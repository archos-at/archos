/** What a person does in a review round: checks the sheet, draws it, owes a response to the revision, or only follows. */
export const REVIEW_ROLES = ['reviews', 'drafts', 'responds', 'follows'] as const
export type ReviewRole = (typeof REVIEW_ROLES)[number]

/** A response to a revision, as an external party gives it. */
export const REVIEW_RESPONSES = ['no_comments', 'comments_proceed', 'comments_revise'] as const
export type ReviewResponse = (typeof REVIEW_RESPONSES)[number]
