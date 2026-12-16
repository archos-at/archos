import { mergeOperations } from '../variants'
import { collaborationOperations } from './collaboration'
import { conversationsOperations } from './conversations'
import { foldersOperations } from './folders'
import { MERGED_ROUTES } from './merged-routes'
import { organizationOperations } from './organization'
import { projectsOperations } from './projects'
import { reviewOperations } from './review'
import { reviewGuestOperations } from './review-guests'
import { routeNamed } from './route-named'

const ROUTES = [
  ...collaborationOperations,
  ...conversationsOperations,
  ...projectsOperations,
  ...organizationOperations,
  ...foldersOperations,
  ...reviewOperations,
  ...reviewGuestOperations,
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

const ONE_VALUE = 'describe-operation with `variant` shows one value’s input.'

const RESOURCE = '`params.resourceType` and `params.resourceId` name a conversation, document or issue'

export const proposalGet = mergeOperations({
  name: 'proposal-get',
  domain: 'collaboration',
  summary: 'Read the open proposed changes (Vorschläge) on a project or shelf, or one',
  description:
    'Proposals are changes the agent suggested (file operations, notes, profile changes) that wait for the ' +
    'person on their card. `view`: `list` the open ones with the documents they name, newest first, by `projectId` ' +
    '(from project-list) or `shelf`, optionally one `kind`, paged by `nextCursor`; `one` (the default) one proposal ' +
    '(`params.id` from the list or the answer’s card) with `canDecide`, whether the person may apply or dismiss it. ' +
    'Decide one with proposal-change. ' +
    ONE_VALUE,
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
    'The person’s decisions on what the agent suggested or did (`params.id`). `act`: `apply` carries out a ' +
    'proposal still `proposed` as the person and returns its `results` (a note may go to the project memory with ' +
    '`memoryScope: project`); `dismiss` rejects it, changing nothing; `undo-change` reverses one change ' +
    'the agent applied (id from conversation-get `view: message-changes`), refused (409) once the object moved ' +
    'on or it was undone already. Each needs the person’s yes and the right its change requires; a proposal decided ' +
    'already is 409. Read proposals with proposal-get. ' +
    ONE_VALUE,
  discriminator: 'act',
  variants: {
    create: route(PROPOSAL_CHANGE.create),
    apply: route(PROPOSAL_CHANGE.apply),
    dismiss: route(PROPOSAL_CHANGE.dismiss),
    'undo-change': route(PROPOSAL_CHANGE['undo-change']),
  },
})

export const peopleList = mergeOperations({
  name: 'people-list',
  domain: 'collaboration',
  summary: 'List people: project members, who has access or is assigned, who can be invited, assigned, mentioned or asked to review, the office’s members and roles',
  description:
    'Who is where, with the user ids the next call takes. `of`: `project-members` the people holding a project role ' +
    '(`params.id`, a project id; `query.scope: organization` lists everyone); `folder-access` who may open a project ' +
    'folder (`params.folderId` from folder-list); `shares` who has access to a resource and with which role, ' +
    '`share-candidates` whom its owner could invite; `assignees` who it is assigned to, `assignee-candidates` whom it ' +
    `could be (${RESOURCE}); \`mention-candidates\` whom a message in a conversation may mention (\`targetId\`, never ` +
    'a typed name); `organization` every member of the office (admins only); `roles` the office’s roles and their ' +
    'slugs; `reviewers` the colleagues who can be asked to review a document (`params.id`, a document id); ' +
    '`review-guests` the guest links of people outside the office on a drawing’s review. Assign with ' +
    'assignment-change. ' +
    ONE_VALUE,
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
    roles: route(PEOPLE_LIST.roles),
    reviewers: route(PEOPLE_LIST.reviewers),
    'review-guests': route(PEOPLE_LIST['review-guests']),
  },
})

export const assignmentChange = mergeOperations({
  name: 'assignment-change',
  domain: 'collaboration',
  summary: 'Assign a person to a conversation, document or issue (zuweisen), or release them',
  description:
    `Who is responsible (zuständig) for a resource: ${RESOURCE}. \`act\`: \`add\` assigns \`userId\` (from ` +
    'people-list `of: assignee-candidates`), which needs the collaborator role and gives no access; `remove` releases ' +
    '`userId` (from `of: assignees`). Both answer the assignees. ' +
    ONE_VALUE,
  discriminator: 'act',
  variants: {
    add: route(ASSIGNMENT_CHANGE.add),
    remove: route(ASSIGNMENT_CHANGE.remove),
  },
})

export const inboxGet = mergeOperations({
  name: 'inbox-get',
  domain: 'collaboration',
  summary: 'Read the person’s inbox (Posteingang), or only its badge count',
  description:
    'The person’s own inbox. `view`: `list` (the default) the items, newest first, filtered to requests waiting on ' +
    'them, unread, pending, archived or all, by type or project, paged by `nextCursor`; an upload’s item reports ' +
    'what was read; `summary` only the number of items waiting, as the badge shows it, cheaper than the list. ' +
    ONE_VALUE,
  discriminator: 'view',
  defaultValue: 'list',
  variants: {
    list: route(INBOX_GET.list),
    summary: route(INBOX_GET.summary),
  },
})

export const inboxChange = mergeOperations({
  name: 'inbox-change',
  domain: 'collaboration',
  summary: 'Put the person’s inbox items away or mark them read, one or all',
  description:
    'Changes what the person’s own inbox shows: archive an item or all of them, bring them back, mark them read or ' +
    'unread. The rows they point to stay as they are. ' +
    ONE_VALUE,
  discriminator: 'act',
  variants: {
    archive: route(INBOX_CHANGE.archive),
    restore: route(INBOX_CHANGE.restore),
    'archive-all': route(INBOX_CHANGE['archive-all']),
    'restore-all': route(INBOX_CHANGE['restore-all']),
    'mark-read': route(INBOX_CHANGE['mark-read']),
    'mark-unread': route(INBOX_CHANGE['mark-unread']),
  },
})

export const memoryGet = mergeOperations({
  name: 'memory-get',
  domain: 'collaboration',
  summary: 'List memory notes (Gedächtnis) of a project, of the person, or of the organization',
  description:
    'What the agent keeps, pinned first then newest, with item ids and `topics` counts, paged by ' +
    '`nextCursor`. `scope`: `project` the facts, decisions and notes of one project (`params.id`, a project id), ' +
    'its members read them; `personal` the notes about the person themself (how they want answers, their role), ' +
    'which only they read; `organization` knowledge every project of the office carries. Change them with ' +
    'memory-change, the personal ones with personal-memory-change. ' +
    ONE_VALUE,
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
    'Writes what the agent keeps (Gedächtnis, merken). `act`: `create` remembers one note, its `scope` ' +
    '(`project`, `personal`, `organization`) deciding who reads it; a personal note that says what one already says ' +
    'returns that one, and content holding a secret is refused. Project memory (`params.id`, a project id; ' +
    '`params.itemId` from memory-get): `project-update` edits an item or sets its status (`dismissed`, ' +
    '`superseded`) rather than deleting it, `project-delete` deletes one for good, `project-topic-rename` renames or ' +
    'merges a topic; `extract-experience` reads a closing project’s documents once into suggestions a person ' +
    'confirms (a paid model call). Organization memory, a convention for every project (`params.itemId` from ' +
    'memory-get): `organization-update`, `organization-delete` (for good). Edit or forget the person’s own notes ' +
    'with personal-memory-change. ' +
    ONE_VALUE,
  discriminator: 'act',
  variants: {
    create: route(MEMORY_CHANGE.create),
    'project-create': route(MEMORY_CHANGE['project-create']),
    'project-update': route(MEMORY_CHANGE['project-update']),
    'project-delete': route(MEMORY_CHANGE['project-delete']),
    'project-topic-rename': route(MEMORY_CHANGE['project-topic-rename']),
    'organization-create': route(MEMORY_CHANGE['organization-create']),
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
    'The notes about the person themself, which only they read (`params.itemId` from memory-get `scope: personal`). ' +
    '`act`: `update` changes a note’s kind, content, pin or topic; `forget` removes the note that says `content`, ' +
    'never one the person wrote or pinned themself; `delete` removes one by id for good; `topic-rename` renames or ' +
    'merges a topic (`to: null` ungroups); `topic-delete` deletes every note on a topic for good; `clear` deletes ' +
    'all of them for good, project and organization memory untouched. Keep a new note with memory-change ' +
    '`act: create`, `scope: personal`. ' +
    ONE_VALUE,
  discriminator: 'act',
  variants: {
    create: route(PERSONAL_MEMORY_CHANGE.create),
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
