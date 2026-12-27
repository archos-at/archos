import type { InboxItem } from '@/lib/db/schema/inbox'
import { canonicalInboxType } from './types'

export type MatterFacts = Pick<InboxItem, 'type' | 'resourceType' | 'resourceId' | 'groupKey'> & { anchorId?: string | null; payload?: Record<string, unknown> | null }

/** What an item is about, whatever happened to it. Items of one matter are one entry for the person. */
export function matterKeyOf({ type, resourceType, resourceId, anchorId, groupKey, payload }: MatterFacts): string {
  const [family] = canonicalInboxType(type).split('.')
  if (family === 'task_run') return `task:${typeof payload?.jobId === 'string' ? payload.jobId : (anchorId ?? resourceId)}`
  if (resourceType === 'document') return `document:${resourceId}`
  if (family === 'inbound_mail') return `mail:${resourceId}`
  if (type === 'document.quarantined' || type === 'document.release_requested') return `quarantine:${resourceId}`
  if (family === 'annotation' && anchorId) return `issue:${anchorId}`
  if (resourceType === 'conversation') return `conversation:${resourceId}`
  if (resourceType === 'upload_batch') return `upload:${resourceId}`
  return groupKey
}
