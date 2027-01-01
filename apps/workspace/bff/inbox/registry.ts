import { INBOX_ITEM_TYPES, type InboxItemType, type InboxTargetType } from '@/lib/db/schema/inbox'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import type { PushCategory, PushUrgency } from './push-categories'
import { INBOUND_MAIL_TYPE_DEFINITIONS } from './inbound-mail-types'
import { canonicalInboxType, isMarkAnchored } from './types'

export { appendedGroupAnchor } from './inbound-mail-types'

export type InboxTypeGate = 'collaboration' | 'decisions' | 'operational' | 'platform'

export interface InboxTypeDefinition {
  readonly actionable: boolean
  readonly grouping: 'collapse' | 'per-anchor'
  readonly gate: InboxTypeGate
  readonly push: InboxPushPolicy
}

export interface InboxPushPolicy {
  readonly category: PushCategory
  readonly urgency: PushUrgency
  readonly yours?: PushCategory
  readonly fold?: InboxPushFold
}

export interface InboxPushFold {
  readonly parts: Readonly<Record<string, string>>
}

export const INBOX_TYPE_DEFINITIONS: Record<InboxItemType, InboxTypeDefinition> = {
  'mention.requested': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'collaboration',
    push: { category: 'requests', urgency: 'high' },
  },
  'mention.answered': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'collaboration',
    push: { category: 'results', urgency: 'normal' },
  },
  'conversation.shared_with_you': {
    actionable: false,
    grouping: 'collapse',
    gate: 'collaboration',
    push: { category: 'access', urgency: 'normal' },
  },
  'conversation.activity': {
    actionable: false,
    grouping: 'collapse',
    gate: 'collaboration',
    push: { category: 'activity', urgency: 'low' },
  },
  'cad.computer_outdated': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'office', urgency: 'normal' },
  },
  'file_server.connected_by_link': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'office', urgency: 'normal' },
  },
  'file_server.away': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'office', urgency: 'normal' },
  },
  'file_server.read_through': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'office', urgency: 'normal' },
  },
  'file_server.newer_state': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'file_server.folder_requested': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'normal' },
  },
  'file_server.project_folder_linked': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'storage.quota_warning': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'office', urgency: 'normal' },
  },
  'document.assigned_to_you': {
    actionable: false,
    grouping: 'collapse',
    gate: 'collaboration',
    push: { category: 'access', urgency: 'normal' },
  },
  'project.member_added': {
    actionable: false,
    grouping: 'collapse',
    gate: 'operational',
    push: { category: 'access', urgency: 'normal' },
  },
  'project.role_changed': {
    actionable: false,
    grouping: 'collapse',
    gate: 'operational',
    push: { category: 'access', urgency: 'normal' },
  },
  'resource.ownership_taken': {
    actionable: false,
    grouping: 'collapse',
    gate: 'collaboration',
    push: { category: 'access', urgency: 'normal' },
  },
  'task_run.completed': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'low' },
  },
  'task_run.failed': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'task_run.waiting': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'high' },
  },
  'document.review_requested': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'normal' },
  },
  'document.review_decided': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'drawing_review.response_requested': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'normal' },
  },
  'drawing_review.responded': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'drawing_review.minutes_sent': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'mail_import.completed': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'low' },
  },
  'mail_import.failed': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'feedback.submitted': {
    actionable: false,
    grouping: 'collapse',
    gate: 'platform',
    push: { category: 'office', urgency: 'low' },
  },
  'feedback.replied': {
    actionable: false,
    grouping: 'collapse',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'upload.completed': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'activity', urgency: 'low' },
  },
  'document.quarantined': {
    actionable: true,
    grouping: 'collapse',
    gate: 'operational',
    push: { category: 'requests', urgency: 'normal' },
  },
  'document.release_requested': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'normal' },
  },
  'document.new_revision': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'activity', urgency: 'low' },
  },
  'agent.work_done': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'low' },
  },
  'agent.work_failed': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'agent.asks_you': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'high' },
  },
  'agent.revision_checked': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'low' },
  },
  'agent.proposal_waiting': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'normal' },
  },
  'base_knowledge.new_edition': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'office', urgency: 'low' },
  },
  'document.fire_rating_changed': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'office', urgency: 'normal' },
  },
  'annotation.looks_done': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'activity', urgency: 'low' },
  },
  'agent.intake_ready': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'normal' },
  },
  'annotation.assigned_to_you': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: {
      category: 'requests',
      urgency: 'normal',
      fold: {
        parts: {
          overdue: 'overdue',
          due_soon: 'due_soon',
          nudged: 'nudged',
          done: 'done',
          person: 'assigned',
          piloti: 'assigned',
          due: 'redated',
          due_piloti: 'redated',
          due_cleared: 'redated',
          due_cleared_piloti: 'redated',
          issue: 'assigned',
          issue_agent: 'assigned',
          issue_redated: 'redated',
          issue_redated_agent: 'redated',
          issue_due_soon: 'due_soon',
          issue_overdue: 'overdue',
        },
      },
    },
  },
  'annotation.activity': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: {
      category: 'activity',
      urgency: 'low',
      yours: 'results',
      fold: {
        parts: {
          reply: 'reply',
          resolved: 'resolved',
          dismissed: 'dismissed',
          reopened: 'reopened',
          created: 'created',
          created_piloti: 'created',
          issue_reply: 'reply',
          issue_reply_agent: 'reply',
          issue_closed: 'resolved',
          issue_resolved: 'resolved',
          issue_dismissed: 'dismissed',
        },
      },
    },
  },
  'annotation.mentioned': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'high' },
  },
  'document.mentioned': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'high' },
  },
  'decision.confirm_requested': {
    actionable: true,
    grouping: 'collapse',
    gate: 'decisions',
    push: { category: 'requests', urgency: 'normal' },
  },
  'decision.answered': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'decisions',
    push: { category: 'results', urgency: 'low' },
  },
  'root_sort.ready': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'root_sort.failed': {
    actionable: false,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'results', urgency: 'normal' },
  },
  'office_shelf.norm_suggested': {
    actionable: true,
    grouping: 'per-anchor',
    gate: 'operational',
    push: { category: 'requests', urgency: 'normal' },
  },
  ...INBOUND_MAIL_TYPE_DEFINITIONS,
}

export const MARK_ANCHORED_INBOX_TYPES: readonly InboxItemType[] = INBOX_ITEM_TYPES.filter(isMarkAnchored)

export const PROPOSAL_ANCHORED_INBOX_TYPES: readonly InboxItemType[] = ['agent.proposal_waiting', 'office_shelf.norm_suggested']

/** The rows telling of a new Fassung: they open it with its change list, and opening it reads them. */
export const REVISION_INBOX_TYPES: readonly InboxItemType[] = ['document.new_revision', 'document.fire_rating_changed']

export const PASSAGE_INBOX_TYPES: readonly InboxItemType[] = ['document.mentioned']

export const PLATFORM_INBOX_PERMISSION = PLATFORM_PERMISSIONS.settingsView

export function inboxTypeDefinition(type: string): InboxTypeDefinition {
  return INBOX_TYPE_DEFINITIONS[canonicalInboxType(type) as InboxItemType]
}

export function inboxItemIsActionable(type: string): boolean {
  return inboxTypeDefinition(type).actionable
}

export function visibleInboxTypes(collaborationEnabled: boolean, decisionsEnabled: boolean): InboxItemType[] {
  const open: Readonly<Record<InboxTypeGate, boolean>> = {
    operational: true,
    collaboration: collaborationEnabled,
    decisions: decisionsEnabled,
    platform: false,
  }
  return INBOX_ITEM_TYPES.filter((type) => open[INBOX_TYPE_DEFINITIONS[type].gate])
}

export function platformInboxTypes(): InboxItemType[] {
  return INBOX_ITEM_TYPES.filter((type) => INBOX_TYPE_DEFINITIONS[type].gate === 'platform')
}

export function inboxIsReachable(collaborationEnabled: boolean): boolean {
  return visibleInboxTypes(collaborationEnabled, false).length > 0
}

export const MARKS_SET_GROUP_ANCHOR = 'set:'

export function inboxGroupKey(
  type: InboxItemType,
  resourceType: InboxTargetType,
  resourceId: string,
  anchorId?: string | null,
): string {
  const definition = inboxTypeDefinition(type)
  const base = `${type}:${resourceType}:${resourceId}`
  if (definition.grouping === 'collapse') return base
  if (!anchorId) {
    throw new Error(`[inbox] type "${type}" groups per anchor but no anchorId was supplied`)
  }
  return `${base}:${anchorId}`
}
