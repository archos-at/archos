import { ApiError } from '@/lib/api/api-error'
import { documentReadFamily } from './document-status'

export type UncheckedReason = 'still_reading' | 'unread' | 'held'

const MESSAGES: Record<UncheckedReason, string> = {
  still_reading: 'This document is still being read, and its content has not been checked yet',
  unread: 'This document could not be read, so its content was never checked',
  held: 'This document is held back by the check of its content',
}

function reasonOf(status: string): UncheckedReason {
  switch (documentReadFamily(status)) {
    case 'held':
      return 'held'
    case 'failed':
      return 'unread'
    default:
      return status === 'cancelled' || status === 'stored' ? 'unread' : 'still_reading'
  }
}

/** Only for the person who uploaded the document: to everybody else it does not exist until its content is checked. */
export class UncheckedDocumentError extends ApiError {
  constructor(document: { readonly status: string }) {
    const reason = reasonOf(document.status)
    super(404, 'NOT_FOUND', MESSAGES[reason], { reason })
  }
}
