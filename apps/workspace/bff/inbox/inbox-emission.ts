import 'server-only'
import { publishToUser } from '@/lib/events/bus'
import type { InboxItemType, InboxTargetType, NewInboxItem } from '@/lib/db/schema/inbox'
import { enqueueInboxPushes } from '@/lib/push/enqueue'
import { findUserPreferences } from '@/lib/user-preferences/repository'
import { DEFAULT_PUSH_PREFERENCES, INBOX_RULES_KEY, NOTHING_ARRIVES, resolvePushPreferences, type PushPreferences } from './push-categories'
import { matterKeyOf } from './inbox-matter'
import { arrivesInInbox } from './push-policy'
import { upsertInboxItems } from './repository'
import { inboxItemIsActionable } from './registry'
import { canonicalInboxType } from './types'

export interface InboxEmission {
  organizationId: string
  recipientUserId: string
  type: InboxItemType
  resourceType: InboxTargetType
  resourceId: string
  anchorId?: string | null
  actorUserId?: string | null
  groupKey: string
  payload?: Record<string, unknown>
  occurrences?: number
}

export function upsertWaves<T extends { recipientUserId: string; groupKey: string }>(rows: readonly T[]): T[][] {
  const waves: T[][] = []
  const seenByWave: Array<Set<string>> = []
  for (const row of rows) {
    const key = `${row.recipientUserId}\u0000${row.groupKey}`
    let index = seenByWave.findIndex((seen) => !seen.has(key))
    if (index < 0) {
      index = waves.length
      waves.push([])
      seenByWave.push(new Set())
    }
    waves[index].push(row)
    seenByWave[index].add(key)
  }
  return waves
}

async function rulesOf(organizationId: string, userId: string): Promise<PushPreferences> {
  try {
    return resolvePushPreferences((await findUserPreferences(userId, organizationId))?.[INBOX_RULES_KEY])
  } catch (cause) {
    console.warn('[inbox] a person’s delivery rules could not be read, so everything arrives:', cause)
    return DEFAULT_PUSH_PREFERENCES
  }
}

async function mutedAmong(emissions: readonly InboxEmission[]): Promise<ReadonlySet<InboxEmission>> {
  const mutable = emissions.filter((emission) => !arrivesInInbox(emission.type, NOTHING_ARRIVES, emission.payload))
  const personOf = (emission: InboxEmission): string => `${emission.organizationId}\n${emission.recipientUserId}`
  const people = new Map(mutable.map((emission) => [personOf(emission), emission]))
  const rules = new Map(
    await Promise.all(
      [...people].map(async ([person, { organizationId, recipientUserId }]) => [person, await rulesOf(organizationId, recipientUserId)] as const),
    ),
  )
  return new Set(
    mutable.filter((emission) => !arrivesInInbox(emission.type, rules.get(personOf(emission)) ?? DEFAULT_PUSH_PREFERENCES, emission.payload)),
  )
}

export async function emitInboxItems(emissions: InboxEmission[]): Promise<number> {
  const told = emissions.filter((emission) => emission.recipientUserId !== emission.actorUserId)
  const muted = await mutedAmong(told)
  const arrivedAt = new Date()
  const rows: NewInboxItem[] = told.map((emission) => ({
      organizationId: emission.organizationId,
      recipientUserId: emission.recipientUserId,
      type: emission.type,
      resourceType: emission.resourceType,
      resourceId: emission.resourceId,
      anchorId: emission.anchorId ?? null,
      actorUserId: emission.actorUserId ?? null,
      groupKey: emission.groupKey,
      actionable: inboxItemIsActionable(emission.type),
      payload: emission.payload ?? {},
      matterKey: matterKeyOf(emission),
      ...(inboxItemIsActionable(emission.type) && emission.actorUserId && { askedBy: emission.actorUserId, askedAt: arrivedAt }),
      count: Math.max(1, Math.floor(emission.occurrences ?? 1)),
      ...(muted.has(emission) && { archivedAt: arrivedAt, readAt: arrivedAt }),
    }))

  if (rows.length === 0) return 0

  const inserted = []
  for (const wave of upsertWaves(rows)) inserted.push(...(await upsertInboxItems(wave)))

  await enqueueInboxPushes(inserted)

  await Promise.all(
    [...new Set(rows.map((row) => row.recipientUserId))].map(async (recipientUserId) => {
      const emission = rows.find((row) => row.recipientUserId === recipientUserId)
      if (!emission) return
      await publishToUser(recipientUserId, {
        kind: 'inbox.changed',
        pending: -1,
        itemType: canonicalInboxType(emission.type) as InboxItemType,
      })
    }),
  )

  return inserted.length
}
