import { inboxClient, type InboxClient } from '@/lib/inbox/client'

/** What a review asks of an inbox. */
export type ReviewInbox = Pick<InboxClient, 'unreadMarks' | 'markMarkRead' | 'markMarksSetRead'>

export function readMarkNews(documentId: string, annotationId: string, client: Pick<ReviewInbox, 'markMarkRead'> = inboxClient): void {
  void client.markMarkRead({ documentId, annotationId }).catch(() => undefined)
}
