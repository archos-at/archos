import 'server-only'
import { publishToUser } from '@/lib/events/bus'
import type { DbTransaction } from '@/lib/db/executor'
import type { InboxItemType } from '@/lib/db/schema/inbox'
import type { ShareableResourceType } from '@/lib/db/schema/resource-shares'
import {
  markItemsInertAnchoredOn,
  markItemsInertForResource,
  markItemsInertForSubjectRow,
  openRecipientsOfGroup,
  reopenItemsAnchoredOn,
  resolveInboxItemsForTargets,
  resolveItemsOfMatter,
  resolveOpenItemsAnchoredOn,
  resolveOpenItemsAnchoredUnder,
  resolveOpenItemsOfType,
  retractOccurrenceAnchoredOn,
  rewriteItemPayloadsAnchoredOn,
  type AnchoredRows,
  type InboxResolutionTarget,
  type OpenItemsOfType,
} from './repository'

export async function openRecipientsOf(organizationId: string, groupKey: string): Promise<string[]> {
  return openRecipientsOfGroup(organizationId, groupKey)
}

export async function resolveInboxItemsFor(
  targets: readonly InboxResolutionTarget[],
): Promise<number> {
  const resolved = await resolveInboxItemsForTargets(targets)
  await Promise.all(
    [...new Set(targets.map((target) => target.recipientUserId))].map((userId) =>
      publishToUser(userId, { kind: 'inbox.changed', pending: -1 }),
    ),
  )
  return resolved
}

export async function resolveInboxItemsAnchoredOn(input: {
  organizationId: string
  types: readonly InboxItemType[]
  anchorId: string
  recipientUserId?: string
}): Promise<number> {
  return nudgeInbox(await resolveOpenItemsAnchoredOn(input))
}

export async function resolveInboxItemsAnchoredUnder(input: Parameters<typeof resolveOpenItemsAnchoredUnder>[0]): Promise<number> {
  return nudgeInbox(await resolveOpenItemsAnchoredUnder(input))
}

export async function reopenInboxItemsAnchoredOn(input: Parameters<typeof reopenItemsAnchoredOn>[0]): Promise<number> {
  return nudgeInbox(await reopenItemsAnchoredOn(input))
}

export async function resolveInboxItemsOfType(input: OpenItemsOfType): Promise<number> {
  return nudgeInbox(await resolveOpenItemsOfType(input))
}

export async function resolveInboxItemsOfMatter(input: Parameters<typeof resolveItemsOfMatter>[0]): Promise<number> {
  return nudgeInbox(await resolveItemsOfMatter(input))
}

export async function nudgeInbox(recipients: readonly string[]): Promise<number> {
  await Promise.all(recipients.map((userId) => publishToUser(userId, { kind: 'inbox.changed', pending: -1 })))
  return recipients.length
}

export async function markInboxItemsInertAnchoredOn(input: AnchoredRows): Promise<number> {
  return nudgeInbox(await markItemsInertAnchoredOn(input))
}

export async function markInboxItemsInertWithin(tx: DbTransaction, input: AnchoredRows): Promise<string[]> {
  return markItemsInertAnchoredOn(input, tx)
}

export async function retractInboxOccurrenceAnchoredOn(
  input: AnchoredRows & { clear: readonly string[]; inertWhenSpent: boolean }
): Promise<number> {
  return nudgeInbox(await retractOccurrenceAnchoredOn(input))
}

export async function rewriteInboxPayloadsAnchoredOn(input: AnchoredRows & { facts: Record<string, unknown> }): Promise<number> {
  return nudgeInbox(await rewriteItemPayloadsAnchoredOn(input))
}

export async function markItemsInertForSubject(
  resourceType: ShareableResourceType,
  resourceId: string,
  subjectUserId: string,
): Promise<number> {
  const affected = await markItemsInertForSubjectRow(resourceType, resourceId, subjectUserId)
  if (affected > 0) {
    await publishToUser(subjectUserId, { kind: 'inbox.changed', pending: -1 })
  }
  return affected
}

export async function markItemsInertForDeletedResource(
  resourceType: ShareableResourceType,
  resourceId: string,
): Promise<number> {
  return markItemsInertForResource(resourceType, resourceId)
}
