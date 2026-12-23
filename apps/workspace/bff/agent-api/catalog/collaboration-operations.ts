import { mergeOperations } from '../variants'
import { collaborationOperations } from './collaboration'
import { conversationsOperations } from './conversations'
import { foldersOperations } from './folders'
import { MERGED_ROUTES } from './merged-routes'
import { organizationOperations } from './organization'
import { organizationInvitationOperations } from './organization-invitations'
import { projectsOperations } from './projects'
import { reviewOperations } from './review'
import { reviewGuestOperations } from './review-guests'
import { projectIssueOperations } from './project-issues'
import { routeNamed } from './route-named'
import { workModeOperations } from './work-mode'

const ROUTES = [
  ...collaborationOperations,
  ...conversationsOperations,
  ...projectsOperations,
  ...organizationOperations,
  ...organizationInvitationOperations,
  ...foldersOperations,
  ...projectIssueOperations,
  ...reviewOperations,
  ...reviewGuestOperations,
  ...workModeOperations,
] as const

type CollaborationRouteName = (typeof ROUTES)[number]['name']

const route = <const N extends CollaborationRouteName>(name: N) => routeNamed(ROUTES, name)

const PROPOSAL_GET = MERGED_ROUTES['proposal-get']
const PROPOSAL_CHANGE = MERGED_ROUTES['proposal-change']
const PEOPLE_LIST = MERGED_ROUTES['people-list']
const ASSIGNMENT_CHANGE = MERGED_ROUTES['assignment-change']
const INBOX_GET = MERGED_ROUTES['inbox-get']
const INBOX_CHANGE = MERGED_ROUTES['inbox-change']
const MEMORY_GET = MERGED_ROUTES['memory-get']
const MEMORY_CHANGE = MERGED_ROUTES['memory-change']
const PERSONAL_MEMORY_CHANGE = MERGED_ROUTES['personal-memory-change']

const RESOURCE = '`resourceType` and `resourceId` name a conversation, document or issue'

export const proposalGet = mergeOperations({
  name: 'proposal-get',
  domain: 'collaboration',
  summary: 'Read the open proposed changes, everywhere or of one project or shelf, or one',
  description:
    'Proposals are changes the agent suggested (file operations, notes, profile changes) that wait for the ' +
    'person on their card. `view`: `list` the open ones with the documents they name, newest first, everywhere the person can open or of one `projectId` ' +
    '(from project-list) or `shelf`, optionally one `kind`, paged by `nextCursor`; `one` (the default) one proposal ' +
    '(`id` from the list or the answer’s card) with `canDecide`, whether the person may apply or dismiss it. ' +
    'Decide one with proposal-change.',
  discriminator: 'view',
  defaultValue: 'one',
  variants: {
    list: route(PROPOSAL_GET.list),
    one: route(PROPOSAL_GET.one),
  },
})

export const proposalChange = mergeOperations({
  name: 'proposal-change',
  domain: 'collaboration',
  summary: 'Decide a proposed change as the person: apply or dismiss it, or undo a change the agent made',
  description:
    'Changes that wait on a person’s yes: what the agent suggests, and what it did (`id` where one exists). ' +
    'Each `act` says in its own description what it does and who may run it; every one needs the right its change ' +
    'requires, and a proposal decided already is 409. Read proposals with proposal-get.',
  discriminator: 'act',
  variants: {
    create: route(PROPOSAL_CHANGE.create),
    apply: route(PROPOSAL_CHANGE.apply),
    dismiss: route(PROPOSAL_CHANGE.dismiss),
    'undo-change': route(PROPOSAL_CHANGE['undo-change']),
    'take-back': route(PROPOSAL_CHANGE['take-back']),
  },
})

export const peopleList = mergeOperations({
  name: 'people-list',
  domain: 'collaboration',
  summary: 'List people: project members, who has access or is assigned, who can be invited, assigned, mentioned or asked to review, the office’s members and roles',
  description:
    'Who is where, with the user ids the next call takes. `of`: `project-members` the people holding a project role ' +
    '(`projectId`; `scope: organization` lists everyone); `folder-access` who may open a project ' +
    'folder (`folderId` from folder-list); `shares` who has access to a resource and with which role, ' +
    '`share-candidates` whom its owner could invite; `assignees` who it is assigned to, `assignee-candidates` whom it ' +
    `could be (${RESOURCE}); \`mention-candidates\` whom a message in a conversation may mention (\`targetId\`, never ` +
    'a typed name); `organization` every member of the office (admins only); `invitations` who is invited to it and has not joined; `roles` the office’s roles and their ' +
    'slugs; `reviewers` the colleagues who can be asked to review a document (`id`, a document id); ' +
    '`review-guests` the guest links of people outside the office on a drawing’s review; `issue-assignees` who can settle an open point ' +
    'of a project (`projectId`). Assign with ' +
    'assignment-change; change who has access with access-change.',
  discriminator: 'of',
  variants: {
    'project-members': route(PEOPLE_LIST['project-members']),
    'folder-access': route(PEOPLE_LIST['folder-access']),
    shares: route(PEOPLE_LIST.shares),
    'share-candidates': route(PEOPLE_LIST['share-candidates']),
    assignees: route(PEOPLE_LIST.assignees),
    'assignee-candidates': route(PEOPLE_LIST['assignee-candidates']),
    'mention-candidates': route(PEOPLE_LIST['mention-candidates']),
    organization: route(PEOPLE_LIST.organization),
    invitations: route(PEOPLE_LIST.invitations),
    roles: route(PEOPLE_LIST.roles),
    reviewers: route(PEOPLE_LIST.reviewers),
    'review-guests': route(PEOPLE_LIST['review-guests']),
    'issue-assignees': route(PEOPLE_LIST['issue-assignees']),
  },
})

export const assignmentChange = mergeOperations({
  name: 'assignment-change',
  domain: 'collaboration',
  summary: 'Assign a person to a conversation, document or issue (zuweisen), release them, or remind who still owes the person an answer',
  description:
    `Who is responsible for a resource: ${RESOURCE}. \`act\`: \`add\` assigns \`userId\` (from ` +
    'people-list `of: assignee-candidates`), which needs the collaborator role and gives no access; `remove` releases ' +
    '`userId` (from `of: assignees`). Both answer the assignees. `remind` asks again for what the person asked of others (`id` from inbox-get `view: waiting-on`).',
  discriminator: 'act',
  variants: {
    add: route(ASSIGNMENT_CHANGE.add),
    remove: route(ASSIGNMENT_CHANGE.remove),
    remind: route(ASSIGNMENT_CHANGE.remind),
  },
})

export const inboxGet = mergeOperations({
  name: 'inbox-get',
  domain: 'collaboration',
  summary: 'Read the person’s inbox (Posteingang): what waits for them, reviews, tasks and questions alike, or only its badge count',
  description:
    'The person’s own inbox. `view`: `list` (the default) the items, by `filter`: `requests` (or `pending`) what waits ' +
    'on them, by due date with the overdue first; `news` what only tells them, `later` what is postponed, by its return; ' +
    '`done` (or `archived`) what is over; `unread`, or `all` that is not over; by type, ' +
    'project or `since` a day (or days back such as -7d), paged by `nextCursor`. An issue the person set for themselves sends no item: ' +
    'issue-get `view: project-list`, `assignee: me` lists every issue of theirs. In `counts`, `requests`, `news` and `later` say how many matters ' +
    'those lists are about (items sharing a `matterKey` are one), `unread` how many have unread news. An upload’s item reports what was read; ' +
    '`summary` only what the bell shows, cheaper than the list: `pending` how many people wait, `unread` the unread news; ' +
    '`waiting-on` what the person asked of others and has no answer to yet.',
  discriminator: 'view',
  defaultValue: 'list',
  variants: {
    list: route(INBOX_GET.list),
    summary: route(INBOX_GET.summary),
    'waiting-on': route(INBOX_GET['waiting-on']),
  },
})

export const inboxChange = mergeOperations({
  name: 'inbox-change',
  domain: 'collaboration',
  summary: 'Put the person’s inbox items away, postpone them or mark them read, one or all',
  description:
    'Changes what the person’s own inbox shows: archive an item or all of them, bring them back, postpone one (`snooze`) or end that (`unsnooze`), mark them read or ' +
    'unread. The rows they point to stay as they are.',
  discriminator: 'act',
  variants: {
    archive: route(INBOX_CHANGE.archive),
    restore: route(INBOX_CHANGE.restore),
    snooze: route(INBOX_CHANGE.snooze),
    unsnooze: route(INBOX_CHANGE.unsnooze),
    'archive-all': route(INBOX_CHANGE['archive-all']),
    'restore-all': route(INBOX_CHANGE['restore-all']),
    'mark-read': route(INBOX_CHANGE['mark-read']),
    'mark-unread': route(INBOX_CHANGE['mark-unread']),
  },
})

export const memoryGet = mergeOperations({
  name: 'memory-get',
  domain: 'collaboration',
  summary: 'List memory notes of a project, of the person, or of the organization',
  description:
    'What the agent keeps, pinned first then newest, with item ids and `topics` counts, paged by ' +
    '`nextCursor`. `scope`: `project` the facts, decisions and notes of one project (`projectId`), ' +
    'its members read them; `personal` the notes about the person themself (how they want answers, their role), ' +
    'which only they read; `organization` knowledge every project of the office carries. Change them with ' +
    'memory-change, the personal ones with personal-memory-change.',
  discriminator: 'scope',
  variants: {
    project: route(MEMORY_GET.project),
    personal: route(MEMORY_GET.personal),
    organization: route(MEMORY_GET.organization),
  },
})

export const memoryChange = mergeOperations({
  name: 'memory-change',
  domain: 'collaboration',
  summary: 'Remember a note in project, personal or organization memory; edit or delete project and organization memory',
  description:
    'Writes what the agent keeps. `act`: `create` remembers one note, its `scope` ' +
    '(`project`, `personal`, `organization`) deciding who reads it; a personal note that says what one already says ' +
    'returns that one, and content holding a secret is refused. Project memory (`projectId`; ' +
    '`itemId` from memory-get): `project-update` edits an item or sets its status (`dismissed`, ' +
    '`superseded`) rather than deleting it, `project-delete` deletes one for good, `project-topic-rename` renames or ' +
    'merges a topic; `extract-experience` reads a closing project’s documents once into suggestions a person ' +
    'confirms (a paid model call). Organization memory, a convention for every project (`itemId` from ' +
    'memory-get): `organization-update`, `organization-delete` (for good). Edit or forget the person’s own notes ' +
    'with personal-memory-change.',
  discriminator: 'act',
  variants: {
    create: route(MEMORY_CHANGE.create),
    'project-update': route(MEMORY_CHANGE['project-update']),
    'project-delete': route(MEMORY_CHANGE['project-delete']),
    'project-topic-rename': route(MEMORY_CHANGE['project-topic-rename']),
    'organization-update': route(MEMORY_CHANGE['organization-update']),
    'organization-delete': route(MEMORY_CHANGE['organization-delete']),
    'extract-experience': route(MEMORY_CHANGE['extract-experience']),
  },
})

export const personalMemoryChange = mergeOperations({
  name: 'personal-memory-change',
  domain: 'collaboration',
  summary: 'Edit, forget or delete the person’s own memory notes and topics, or clear them all',
  description:
    'The notes about the person themself, which only they read (`itemId` from memory-get `scope: personal`). ' +
    '`act`: `update` changes a note’s kind, content, pin or topic; `forget` removes the note that says `content`, ' +
    'never one the person wrote or pinned themself; `delete` removes one by id for good; `topic-rename` renames or ' +
    'merges a topic (`to: null` ungroups); `topic-delete` deletes every note on a topic for good; `clear` deletes ' +
    'all of them for good, project and organization memory untouched. Keep a new note with memory-change ' +
    '`act: create`, `scope: personal`.',
  discriminator: 'act',
  variants: {
    update: route(PERSONAL_MEMORY_CHANGE.update),
    delete: route(PERSONAL_MEMORY_CHANGE.delete),
    forget: route(PERSONAL_MEMORY_CHANGE.forget),
    'topic-rename': route(PERSONAL_MEMORY_CHANGE['topic-rename']),
    'topic-delete': route(PERSONAL_MEMORY_CHANGE['topic-delete']),
    clear: route(PERSONAL_MEMORY_CHANGE.clear),
  },
})

export const collaborationMergedOperations = [
  proposalGet,
  proposalChange,
  peopleList,
  assignmentChange,
  inboxGet,
  inboxChange,
  memoryGet,
  memoryChange,
  personalMemoryChange,
] as const
