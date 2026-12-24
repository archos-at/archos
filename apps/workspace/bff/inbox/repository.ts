import 'server-only'

export { INBOX_LIST_LIMIT } from './types'
export type { InboxListFilter } from './types'

export {
  deleteItemsForResource,
  deleteOrphanedInboxItems,
  pruneInboxItemsOlderThan,
  upsertInboxItem,
  upsertInboxItems,
} from './inbox-item-writes'

export {
  countInboxFilters,
  countInboxBadge,
  countRequestsByWork,
  findInboxItemForRecipient,
  findLiveInboxGroupKeys,
  listInboxItems,
  listInboxTypesForRecipient,
  listTouchedOfType,
  listUnreadAnchors,
  openRecipientsOfGroup,
  readGroupPayloads,
  recipientsHoldingGroup,
  UNREAD_ANCHORS_LIMIT,
} from './inbox-item-queries'
export type { InboxCursor, ListedInboxItem, ListInboxOptions, RequestsByWork } from './inbox-item-queries'

export { endItemsOfDeletedProjects } from './inbox-deleted-projects'

export { EVERY_INBOX_TYPE } from './inbox-item-predicates'
export type { InboxTypeScope } from './inbox-item-predicates'

export {
  archiveAllInboxItems,
  archiveInboxItem,
  archiveInboxItemsOfType,
  markAllInboxItemsRead,
  markAnchorItemsRead,
  markInboxItemsRead,
  markInboxItemsUnread,
  markInboxNewsRead,
  markResourceItemsRead,
  returnSnoozedItem,
  snoozeInboxItem,
  unsnoozeInboxItem,
  unarchiveInboxItem,
  unarchiveInboxItemsArchivedAt,
} from './inbox-item-state-changes'

export {
  markItemsInertAnchoredOn,
  markItemsInertForResource,
  markItemsInertForSubjectInProject,
  markItemsInertForSubjectRow,
  resolveInboxItemsForTargets,
  resolveItemsOfMatter,
  reopenItemsAnchoredOn,
  resolveOpenItemsAnchoredOn,
  resolveOpenItemsOfType,
  retractOccurrenceAnchoredOn,
  rewriteItemPayloadsAnchoredOn,
} from './inbox-item-lifecycle'
export type { AnchoredRows, InboxResolutionTarget, OpenItemsOfType } from './inbox-item-lifecycle'
