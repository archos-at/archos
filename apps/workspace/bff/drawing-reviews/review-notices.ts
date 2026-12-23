import 'server-only'
import type { Document } from '@/lib/db/schema/documents'
import { documentDisplayName } from '@/lib/documents/display-name'
import { bestEffortInbox } from '@/lib/inbox/best-effort'
import { inboxGroupKey } from '@/lib/inbox/registry'
import { emitInboxItems, resolveInboxItemsAnchoredOn } from '@/lib/inbox/service'
import type { ReviewRecord } from './repository'

const ASKED = 'drawing_review.response_requested'
const ANSWERED = 'drawing_review.responded'

const EXCERPT_LENGTH = 300
const excerptOf = (text: string | null): string | null => (text && text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH - 1)}…` : text)

const owing = (review: ReviewRecord): Set<string> =>
  new Set(review.closedAt ? [] : review.people.filter((person) => person.role === 'responds' && !person.external && !person.response).map((person) => person.personId))

/** Tells who newly owes a response, or owes it by another day, and takes the request back from who no longer does. */
export async function onRoundChanged(doc: Document, before: ReviewRecord | null, after: ReviewRecord, actorUserId: string): Promise<void> {
  const { organizationId } = after
  await bestEffortInbox(`${ASKED} for review ${after.id}`, organizationId, async () => {
    const owe = owing(after)
    const owed = before ? owing(before) : new Set<string>()
    for (const personId of [...owed].filter((id) => !owe.has(id))) {
      await resolveInboxItemsAnchoredOn({ organizationId, types: [ASKED], anchorId: after.id, recipientUserId: personId })
    }
    const redated = before !== null && before.dueOn !== after.dueOn
    await emitInboxItems(
      [...owe]
        .filter((id) => redated || !owed.has(id))
        .map((recipientUserId) => ({
          organizationId,
          recipientUserId,
          type: ASKED,
          resourceType: 'document' as const,
          resourceId: after.documentId,
          anchorId: after.id,
          actorUserId,
          groupKey: inboxGroupKey(ASKED, 'document', after.documentId, after.id),
          payload: { subject: documentDisplayName(doc), excerpt: excerptOf(after.note), dueOn: after.dueOn },
        }))
    )
  })
}

/** The one who started the round learns what each answered, whether a colleague or a guest. */
export async function onRoundAnswered(doc: Document, review: ReviewRecord, personId: string): Promise<void> {
  const { organizationId } = review
  const person = review.people.find((one) => one.personId === personId)
  if (!person?.response) return
  await bestEffortInbox(`${ANSWERED} for review ${review.id}`, organizationId, async () => {
    if (!person.external) await resolveInboxItemsAnchoredOn({ organizationId, types: [ASKED], anchorId: review.id, recipientUserId: personId })
    await emitInboxItems([
      {
        organizationId,
        recipientUserId: review.startedBy,
        type: ANSWERED,
        resourceType: 'document',
        resourceId: review.documentId,
        anchorId: review.id,
        actorUserId: personId,
        groupKey: inboxGroupKey(ANSWERED, 'document', review.documentId, `${review.id}:${personId}`),
        payload: { subject: documentDisplayName(doc), actorName: person.name, excerpt: excerptOf(person.responseNote), variant: person.response },
      },
    ])
  })
}
