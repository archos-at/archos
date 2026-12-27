import { z } from 'zod'
import {
  archiveAllSchema,
  inboxListQuerySchema,
  snoozeSchema,
  markReadSchema,
  markUnreadSchema,
  unarchiveAllSchema,
  unreadAnchorsQuerySchema,
} from '@/lib/inbox/inbox-wire'
import { pushPreferencesPatchSchema } from '@/lib/inbox/push-categories'
import { remindDecisionSchema } from '@/lib/project-decisions/wire'
import type { AgentOperation } from '../operation'

const inboxItemParams = z.object({ id: z.string().describe('The inbox item id (a UUID), from inbox-get `view: list`.') })

export const inboxOperations = [
  {
    name: 'inbox-list',
    domain: 'collaboration',
    summary: 'List the person’s inbox',
    description:
      'The person’s own inbox. Every item is in one place: `requests` (or `pending`) waits on them, `news` only tells them, ' +
      '`later` is postponed until its `snoozedUntil`, `done` (or `archived`) is over. `unread` is what of the first two is unread, ' +
      '`all` (default) everything not over; `type`, `projectId` and `since` (a day, or days back such as -7d) narrow it. Page with `nextCursor`. An `upload.completed` ' +
      'item of a project upload carries `uploadReport`: documents read by document type, new findings (read them ' +
      'with project-get `view: findings`), references the project cannot resolve and pages not read in full.',
    method: 'GET',
    path: '/api/inbox',
    query: inboxListQuerySchema,
    spansProjects: 'always',
    load: () => import('@/app/api/inbox/route'),
  },
  {
    name: 'inbox-summary-get',
    domain: 'collaboration',
    summary: 'Read the inbox badge count',
    description: 'How many people wait on the person (the agent counts as one) and how much news is unread, as the inbox badge shows it. Cheaper than `view: list`.',
    method: 'GET',
    path: '/api/inbox/summary',
    load: () => import('@/app/api/inbox/summary/route'),
  },
  {
    name: 'inbox-waiting-on-get',
    domain: 'collaboration',
    summary: 'Read what the person asked of others and has no answer to yet',
    description:
      'What the person is waiting for: `waiting`, each with who was asked (`people`, with `promisedFor` where one said when), since when, by which day (`dueOn`) and ' +
      'whether they can be reminded today (`canRemind`). `external` ones were asked of review guests, who are reached by their link.',
    method: 'GET',
    path: '/api/inbox/waiting',
    spansProjects: 'always',
    load: () => import('@/app/api/inbox/waiting/route'),
  },
  {
    name: 'inbox-waiting-on-remind',
    domain: 'collaboration',
    summary: 'Remind others of what the person asked them',
    description:
      'Brings a request the person made (id from inbox-get `view: waiting-on`) back to the top for everyone who still owes the answer and named no day. ' +
      'A decision that waits for a colleague is reminded of by its own id, by whoever recorded it or leads the project (`may.remind`); a `note` goes along in the entry. ' +
      'Once a day; a second time on the same day is refused.',
    method: 'POST',
    path: '/api/inbox/waiting/[id]/remind',
    params: z.object({ id: z.string().describe('The id of the entry, from inbox-get `view: waiting-on`, or of a decision that waits.') }),
    body: remindDecisionSchema,
    load: () => import('@/app/api/inbox/waiting/[id]/remind/route'),
  },
  {
    name: 'inbox-unread-anchor-list',
    domain: 'collaboration',
    summary: 'List unread annotations inside a document',
    description:
      'The ids of the annotations (anchors) in one document whose news the person has not read, as `{ anchorIds }`. ' +
      'resourceId is a document id from document-list. Opening an annotation’s thread clears it.',
    method: 'GET',
    path: '/api/inbox/unread-anchors',
    query: unreadAnchorsQuerySchema,
    load: () => import('@/app/api/inbox/unread-anchors/route'),
  },
  {
    name: 'inbox-item-mark-read',
    domain: 'collaboration',
    summary: 'Mark inbox items read',
    description:
      'Marks read by `itemIds` (from inbox-get `view: list`), or everything with `{ all: true }`, or all the news and nothing that waits ' +
      'with `{ news: true, upTo }` (the `updatedAt` of the newest entry of inbox-get `filter: news`), or the news on one document ' +
      'annotation (`resourceType`, `resourceId`, `anchorId`), or the “new annotations” rows of a document (`marksSet: true`), ' +
      'or its rows telling of a new revision, as opening that revision does (`revisionOpened: true`). ' +
      'Returns the recomputed badge count.',
    method: 'POST',
    path: '/api/inbox/read',
    body: markReadSchema,
    idempotent: true,
    load: () => import('@/app/api/inbox/read/route'),
  },
  {
    name: 'inbox-item-mark-unread',
    domain: 'collaboration',
    summary: 'Mark inbox items unread again',
    description: 'The inverse of `act: mark-read` for `itemIds` from inbox-get `view: list`. Returns the recomputed badge count.',
    method: 'POST',
    path: '/api/inbox/unread',
    body: markUnreadSchema,
    idempotent: true,
    load: () => import('@/app/api/inbox/unread/route'),
  },
  {
    name: 'inbox-item-archive',
    domain: 'collaboration',
    summary: 'Archive an inbox item',
    description:
      'Puts one inbox item (id from inbox-get `view: list`) away. The row survives and can be brought back with ' +
      '`act: restore`.',
    method: 'POST',
    path: '/api/inbox/[id]/archive',
    params: inboxItemParams,
    idempotent: true,
    load: () => import('@/app/api/inbox/[id]/archive/route'),
  },
  {
    name: 'inbox-item-restore',
    domain: 'collaboration',
    summary: 'Take an inbox item out of the archive',
    description:
      'Brings an inbox item the person put away (id from inbox-get `view: list` with filter `done`) back. One that was settled where it came from stays done.',
    method: 'DELETE',
    path: '/api/inbox/[id]/archive',
    params: inboxItemParams,
    destructive: false,
    load: () => import('@/app/api/inbox/[id]/archive/route'),
  },
  {
    name: 'inbox-item-snooze',
    domain: 'collaboration',
    summary: 'Postpone an inbox item',
    description:
      'Takes one inbox item (id from inbox-get `view: list`) out of sight until `until`, when it comes back unread. ' +
      'Anything new on it brings it back sooner. What it asks for stays open meanwhile, and the one who asked sees the moment as the promised day. Send it again to move the moment.',
    method: 'POST',
    path: '/api/inbox/[id]/snooze',
    params: inboxItemParams,
    body: snoozeSchema,
    idempotent: true,
    load: () => import('@/app/api/inbox/[id]/snooze/route'),
  },
  {
    name: 'inbox-item-unsnooze',
    domain: 'collaboration',
    summary: 'Bring a postponed inbox item back now',
    description: 'Ends the postponement of an inbox item (id from inbox-get `view: list` with filter `later`).',
    method: 'DELETE',
    path: '/api/inbox/[id]/snooze',
    params: inboxItemParams,
    destructive: false,
    load: () => import('@/app/api/inbox/[id]/snooze/route'),
  },
  {
    name: 'inbox-archive-all',
    domain: 'collaboration',
    summary: 'Empty the inbox',
    description:
      'Marks every inbox item read and archives it, open requests included; the annotations, reviews and threads ' +
      'they point to stay as they are, and new activity on one brings its item back. Send `{ all: true }`, ' +
      '`{ itemIds }` for exactly those, or `{ news: true, upTo }` for the news alone (`upTo`: the `updatedAt` of the newest entry of inbox-get `filter: news`). ' +
      'Returns the badge count and `archivedAt`, which `act: restore-all` takes to undo exactly this.',
    method: 'POST',
    path: '/api/inbox/archive',
    body: archiveAllSchema,
    idempotent: true,
    load: () => import('@/app/api/inbox/archive/route'),
  },
  {
    name: 'inbox-restore-all',
    domain: 'collaboration',
    summary: 'Undo emptying the inbox',
    description: 'Brings back every item that the `act: archive-all` answering this `archivedAt` put away.',
    method: 'DELETE',
    path: '/api/inbox/archive',
    body: unarchiveAllSchema,
    destructive: false,
    load: () => import('@/app/api/inbox/archive/route'),
  },

  {
    name: 'push-device-list',
    domain: 'collaboration',
    summary: 'List the devices that receive push notifications',
    description: 'The person’s own registered browsers and devices. Ids feed preference-change `act: push-device-remove`.',
    method: 'GET',
    path: '/api/notifications/push/devices',
    load: () => import('@/app/api/notifications/push/devices/route'),
  },
  {
    name: 'push-device-remove',
    domain: 'collaboration',
    summary: 'Stop push notifications to one device',
    description: 'Removes one of the person’s own devices (id from preference-get `view: push-devices`). It receives no more pushes.',
    method: 'DELETE',
    path: '/api/notifications/push/devices/[id]',
    params: z.object({ id: z.string().describe('The device id (a UUID), from preference-get `view: push-devices`.') }),
    load: () => import('@/app/api/notifications/push/devices/[id]/route'),
  },
  {
    name: 'push-preference-get',
    domain: 'collaboration',
    summary: 'Read what arrives in the inbox and what is pushed',
    description:
      'By kind of news: `inbox`, whether it arrives in the person’s inbox at all; `categories`, whether it is pushed as well (categories requests, results, access, activity, office) and whether the lock screen shows content.',
    method: 'GET',
    path: '/api/notifications/push/preferences',
    load: () => import('@/app/api/notifications/push/preferences/route'),
  },
  {
    name: 'push-preference-update',
    domain: 'collaboration',
    summary: 'Change what arrives in the inbox and what is pushed',
    description:
      'Sets `showContent` and/or any of the `inbox` and `categories` booleans. A kind with `inbox` false goes straight to done, ' +
      'read and unpushed; what asks the person for something always arrives. Fields left out stay as they are. Returns the ' +
      'resolved preferences.',
    method: 'PUT',
    path: '/api/notifications/push/preferences',
    body: pushPreferencesPatchSchema,
    load: () => import('@/app/api/notifications/push/preferences/route'),
  },

] as const satisfies readonly AgentOperation[]
