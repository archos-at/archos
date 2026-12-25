import 'server-only'
import type { Document } from '@/lib/db/schema/documents'
import { documentTitle } from '@/lib/documents/display-name'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems } from '@/lib/inbox/service'
import type { MinutesPerson } from './wire'

const SENT = 'drawing_review.minutes_sent'

/** Whether anybody was told: a guest has no inbox, and minutes the inbox did not take are not sent. */
export async function tellOfMinutes(
  doc: Document,
  minutesId: string,
  distribution: readonly MinutesPerson[],
  actorUserId: string
): Promise<boolean> {
  const { organizationId } = doc
  const colleagues = distribution.filter((person) => !person.external)
  if (colleagues.length === 0) return false
  try {
    await emitInboxItems(
      colleagues.map((person) => ({
        organizationId,
        recipientUserId: person.personId,
        type: SENT,
        resourceType: 'document' as const,
        resourceId: doc.id,
        anchorId: minutesId,
        actorUserId,
        groupKey: inboxGroupKey(SENT, 'document', doc.id, minutesId),
        payload: { subject: documentTitle(doc) },
      }))
    )
    return true
  } catch (error) {
    console.error(`[review-meetings] the minutes ${minutesId} were kept but not sent:`, error)
    return false
  }
}
