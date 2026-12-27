import { z } from 'zod'
import {
  assignmentBodySchema,
  assignmentCandidatesQuerySchema,
  assignmentDeleteQuerySchema,
} from '@/lib/assignments/assignment-wire'
import {
  forgetPersonalMemorySchema,
  deletePersonalMemoryTopicSchema,
  listPersonalMemoryQuerySchema,
  patchPersonalMemorySchema,
  renamePersonalMemoryTopicSchema,
} from '@/lib/personal-memory/wire'
import { agentMemoryNoteBodySchema } from '@/lib/memory-notes/wire'
import { grantPostSchema, roleChangeSchema, visibilitySchema } from '@/lib/sharing/sharing-wire'
import { SHAREABLE_RESOURCE_TYPES } from '@/lib/sharing/sharing-vocabulary'
import { applyProposalRequestSchema, createProposalRequestSchema, proposalListQueryShape } from '@/lib/proposals/types'
import { listSessionDocumentsQuerySchema } from '@/lib/session-documents/session-documents-wire'
import { updatePreferencesSchema } from '@/lib/user-preferences/preferences-wire'
import type { AgentOperation } from '../operation'
import { inboxOperations } from './inbox'
import { PRODUCT_NAME } from '@/lib/brand'

const resourceParams = z.object({
  resourceType: z.enum(SHAREABLE_RESOURCE_TYPES).describe('The kind of shareable resource.'),
  resourceId: z.string().describe('The id of that resource, from its list operation.'),
})

const personalMemoryParams = z.object({
  itemId: z.string().describe('The personal memory note id (a UUID), from memory-get `scope: personal`.'),
})

const conversationParams = z.object({
  id: z.string().describe('The conversation id, from conversation-get `view: list`.'),
})

const proposalParams = z.object({
  id: z.string().describe('The proposed change id, from proposal-get `view: list` or the answer’s card.'),
})

export const collaborationOperations = [
  ...inboxOperations,
  {
    name: 'sharing-get',
    domain: 'collaboration',
    summary: 'Read who has access to a resource',
    description:
      'Who has access to a conversation or document: visibility, the people with a grant and their roles, and the person’s own role.',
    method: 'GET',
    path: '/api/sharing/[resourceType]/[resourceId]',
    params: resourceParams,
    load: () => import('@/app/api/sharing/[resourceType]/[resourceId]/route'),
  },
  {
    name: 'sharing-candidate-list',
    domain: 'collaboration',
    summary: 'List who could be invited to a resource',
    description:
      'Members who may be invited to the resource; `needsProjectAccess` flags those who would first need to join the project. Owner only.',
    method: 'GET',
    path: '/api/sharing/[resourceType]/[resourceId]/candidates',
    params: resourceParams,
    load: () => import('@/app/api/sharing/[resourceType]/[resourceId]/candidates/route'),
  },
  {
    name: 'sharing-visibility-set',
    domain: 'collaboration',
    summary: 'Set who beyond the invited people may see a document or conversation',
    description:
      'Sets the resource’s `visibility`: `private` (only the people with a grant), `project` (every member of its project) or ' +
      '`organization` (every member). Only the resource owner may change it. Returns the sharing state as people-list `of: shares` does. ' +
      'Sensitive: the organization switches it on for agents, and the person confirms every call.',
    method: 'PATCH',
    path: '/api/sharing/[resourceType]/[resourceId]',
    params: resourceParams,
    body: visibilitySchema,
    idempotent: true,
    sensitivity: 'access',
    load: () => import('@/app/api/sharing/[resourceType]/[resourceId]/route'),
  },
  {
    name: 'sharing-grant-add',
    domain: 'collaboration',
    summary: 'Grant a person access to a document or conversation',
    description:
      'Grants `subjectUserId` (from people-list `of: share-candidates`) a `role` on the resource: `viewer`, `collaborator` ' +
      '(default) or `owner`. Only the owner may grant. `{ escalate: true }` instead makes a project administrator ' +
      'owner of a resource they can read but do not own, as its own recorded act, and tells its owners; otherwise ' +
      'it answers 404. Returns the sharing state. Sensitive: the organization switches it on for agents, and the ' +
      'person confirms every call.',
    method: 'POST',
    path: '/api/sharing/[resourceType]/[resourceId]/grants',
    params: resourceParams,
    body: grantPostSchema,
    idempotent: false,
    sensitivity: 'access',
    load: () => import('@/app/api/sharing/[resourceType]/[resourceId]/grants/route'),
  },
  {
    name: 'sharing-grant-update',
    domain: 'collaboration',
    summary: 'Change the role a person was granted on a document or conversation',
    description:
      'Sets the `role` (`viewer`, `collaborator`, `owner`) of a person who already has a grant, named by `subjectUserId` as ' +
      'people-list `of: shares` lists them. Only the resource owner may change it, and the last owner cannot step down. Returns the ' +
      'sharing state. Sensitive: the organization switches it on for agents, and the person confirms every call.',
    method: 'PATCH',
    path: '/api/sharing/[resourceType]/[resourceId]/grants',
    params: resourceParams,
    body: roleChangeSchema,
    idempotent: true,
    sensitivity: 'access',
    load: () => import('@/app/api/sharing/[resourceType]/[resourceId]/grants/route'),
  },
  {
    name: 'sharing-grant-revoke',
    domain: 'collaboration',
    summary: 'Revoke a person’s access to a document or conversation',
    description:
      'Removes the grant of `subjectUserId`, as people-list `of: shares` lists them. Naming the person themselves leaves the resource, ' +
      'which needs no ownership; removing somebody else needs the owner. Returns the sharing state. ' +
      'Sensitive: the organization switches it on for agents, and the person confirms every call.',
    method: 'DELETE',
    path: '/api/sharing/[resourceType]/[resourceId]/grants/[subjectUserId]',
    params: resourceParams.extend({
      subjectUserId: z.string().describe('The user id of the person whose grant ends, from people-list `of: shares`.'),
    }),
    sensitivity: 'access',
    load: () => import('@/app/api/sharing/[resourceType]/[resourceId]/grants/[subjectUserId]/route'),
  },

  {
    name: 'assignment-list',
    domain: 'collaboration',
    summary: 'List who a resource is assigned to',
    description: 'The people currently assigned to a shareable resource, as `{ assignees }`.',
    method: 'GET',
    path: '/api/assignments/[resourceType]/[resourceId]',
    params: resourceParams,
    load: () => import('@/app/api/assignments/[resourceType]/[resourceId]/route'),
  },
  {
    name: 'assignment-candidate-list',
    domain: 'collaboration',
    summary: 'List who can be assigned to a resource',
    description:
      'Project members who may be assigned; `access: write` (documents) keeps those who may change the document. Ids feed assignment-change `act: add`.',
    method: 'GET',
    path: '/api/assignments/[resourceType]/[resourceId]/candidates',
    params: resourceParams,
    query: assignmentCandidatesQuerySchema,
    load: () => import('@/app/api/assignments/[resourceType]/[resourceId]/candidates/route'),
  },
  {
    name: 'assignment-add',
    domain: 'collaboration',
    summary: 'Assign a person to a resource',
    description:
      'Assigns a person (`userId` from people-list `of: assignee-candidates`); assignment is not access. Needs the collaborator role. Returns the assignees.',
    method: 'POST',
    path: '/api/assignments/[resourceType]/[resourceId]',
    params: resourceParams,
    body: assignmentBodySchema,
    idempotent: true,
    load: () => import('@/app/api/assignments/[resourceType]/[resourceId]/route'),
  },
  {
    name: 'assignment-remove',
    domain: 'collaboration',
    summary: 'Release a person from a resource',
    description: 'Removes the assignment of `userId` (from people-list `of: assignees`). Returns the updated assignees.',
    method: 'DELETE',
    path: '/api/assignments/[resourceType]/[resourceId]',
    params: resourceParams,
    query: assignmentDeleteQuerySchema,
    load: () => import('@/app/api/assignments/[resourceType]/[resourceId]/route'),
  },

  {
    name: 'conversation-awaiting-get',
    domain: 'collaboration',
    summary: 'See whom a conversation is waiting on',
    description:
      'The open mention requests on a conversation, where it waits for a colleague. Ids feed conversation-change `act: release-mention`.',
    method: 'GET',
    path: '/api/conversations/[id]/awaiting',
    params: conversationParams,
    load: () => import('@/app/api/conversations/[id]/awaiting/route'),
  },
  {
    name: 'conversation-mention-candidate-list',
    domain: 'collaboration',
    summary: 'List who can be mentioned in a conversation',
    description:
      'Who a message here may mention (people and ' + PRODUCT_NAME + '). Use these `targetId` values in conversation-message-change `act: add`, never typed names.',
    method: 'GET',
    path: '/api/conversations/[id]/mention-candidates',
    params: conversationParams,
    load: () => import('@/app/api/conversations/[id]/mention-candidates/route'),
  },
  {
    name: 'mention-request-release',
    domain: 'collaboration',
    summary: 'Carry on without the person a thread waits on',
    description:
      'Releases an open hand-off (id from conversation-get `view: awaiting`) so the thread stops waiting. Any contributor may. The colleague’s inbox item is settled.',
    method: 'POST',
    path: '/api/mentions/[requestId]/release',
    params: z.object({
      requestId: z.string().describe('The mention request id, from conversation-get `view: awaiting`.'),
    }),
    destructive: true,
    load: () => import('@/app/api/mentions/[requestId]/release/route'),
  },

  {
    name: 'proposal-list',
    domain: 'collaboration',
    summary: 'List the open proposed changes, everywhere or of one project or shelf',
    description:
      PRODUCT_NAME + '’s open proposals (file operations, notes, profile changes) with the documents they name, newest first: everywhere the ' +
      'person can open, or of one `projectId` (from project-list) or `shelf`, optionally of one `kind`. Page with `nextCursor`. Ids feed proposal-get; the person decides each.',
    method: 'GET',
    path: '/api/proposals',
    query: proposalListQueryShape,
    spansProjects: 'unlessScoped',
    load: () => import('@/app/api/proposals/route'),
  },
  {
    name: 'proposal-create',
    domain: 'collaboration',
    summary: 'Propose a change the person accepts on its card',
    description:
      'Stores a change the agent suggests in this conversation: a file operation (`file_operation`), a note to keep ' +
      '(`memory`) or a profile change (`project_profile`), each with its `payload`. Nothing changes until the person ' +
      'applies it on its card. `originCardIndex` names the answer’s card that shows it; the same card again ' +
      'returns the first proposal. Answers `{ id, status }`. Only in a turn of a conversation in a project.',
    method: 'POST',
    path: '/api/proposals',
    body: createProposalRequestSchema,
    load: () => import('@/app/api/proposals/route'),
  },
  {
    name: 'proposal-get',
    domain: 'collaboration',
    summary: 'Read one proposed change',
    description: 'One proposal as the person may see it, with `canDecide` telling whether they may apply or dismiss it.',
    method: 'GET',
    path: '/api/proposals/[id]',
    params: proposalParams,
    load: () => import('@/app/api/proposals/[id]/route')
  },
  {
    name: 'proposal-apply',
    domain: 'collaboration',
    summary: 'Apply a proposed change',
    description:
      'Carries out a still `proposed` proposal as the person (409 otherwise); returns it with its `results`. Body optional: ' +
      '`memoryScope: project` keeps a note on the project. Needs the right its kind requires.',
    method: 'POST',
    path: '/api/proposals/[id]/apply',
    params: proposalParams,
    body: applyProposalRequestSchema,
    personDecides: true,
    load: () => import('@/app/api/proposals/[id]/apply/route'),
  },
  {
    name: 'proposal-dismiss',
    domain: 'collaboration',
    summary: 'Dismiss a proposed change',
    description: 'Rejects a proposal that is still `proposed` (409 otherwise). Nothing is changed in the workspace.',
    method: 'POST',
    path: '/api/proposals/[id]/dismiss',
    params: proposalParams,
    personDecides: true,
    load: () => import('@/app/api/proposals/[id]/dismiss/route'),
  },
  {
    name: 'agent-change-undo',
    domain: 'collaboration',
    summary: 'Undo a change ' + PRODUCT_NAME + ' made',
    description:
      'Reverses one change ' + PRODUCT_NAME + ' applied (id from conversation-get `view: message-changes`); 409 `moved-on` if the object changed since, or `already-undone`. Runs with the person’s rights.',
    method: 'POST',
    destructive: true,
    personDecides: true,
    path: '/api/piloti-changes/[id]/undo',
    params: z.object({ id: z.string().describe('The change id (a UUID), from conversation-get `view: message-changes`.') }),
    load: () => import('@/app/api/piloti-changes/[id]/undo/route'),
  },

  {
    name: 'user-preference-get',
    domain: 'collaboration',
    summary: 'Read the person’s preferences',
    description: 'The person’s own preference bag (language, active project and other UI settings) as `{ prefs }`.',
    method: 'GET',
    path: '/api/user/preferences',
    load: () => import('@/app/api/user/preferences/route'),
  },
  {
    name: 'user-preference-update',
    domain: 'collaboration',
    summary: 'Change the person’s preferences',
    description:
      'Merges `prefs` into the person’s preference bag; keys not named stay. Setting `locale` also switches the ' +
      'interface language. Returns the merged `{ prefs }`.',
    method: 'POST',
    path: '/api/user/preferences',
    body: updatePreferencesSchema,
    idempotent: true,
    load: () => import('@/app/api/user/preferences/route'),
  },

  {
    name: 'personal-memory-list',
    domain: 'collaboration',
    summary: 'List the person’s personal memory',
    description:
      'The notes kept about the person themself (how they want answers, their role and recurring topics), ' +
      'pinned first then newest, as `{ items, nextCursor }`. Only this person reads these notes: no colleague and no administrator of the ' +
      'organization sees them. `topics` counts all the person’s notes. Item ids feed personal-memory-change `act: update` and `act: delete`.',
    method: 'GET',
    path: '/api/user/memory',
    query: listPersonalMemoryQuerySchema,
    load: () => import('@/app/api/user/memory/route'),
  },
  {
    name: 'memory-note-create',
    domain: 'collaboration',
    summary: 'Remember a note in project, personal or organization memory',
    description:
      'Writes one memory note; `scope` decides who reads it. Where `act: decision-record` is offered, what was decided on a project ' +
      'is no note: it goes in its decision log with that act. Answers `{ item, created }`: a personal note saying what one ' +
      'already says returns that one (200, created false). 400 when the content holds a secret.',
    method: 'POST',
    path: '/api/memory/notes',
    body: agentMemoryNoteBodySchema,
    unshownFields: ['provenanceType', 'salience', 'restrictedCollections', 'restrictionJudge'],
    load: () => import('@/app/api/memory/notes/route'),
  },
  {
    name: 'personal-memory-forget',
    domain: 'collaboration',
    summary: 'Forget a personal memory note by what it says',
    description:
      'Removes the person’s own note that says `content`. Answers `{ removedId, refused: null }`, or `{ removedId: null, refused }`: ' +
      '`not_found` when no note says it, `curated` when the person wrote or pinned the note themself, which only they remove, ' +
      'in their personal memory settings. Never write a contradicting note in place of one that stays.',
    method: 'POST',
    path: '/api/user/memory/forget',
    body: forgetPersonalMemorySchema,
    destructive: true,
    load: () => import('@/app/api/user/memory/forget/route'),
  },
  {
    name: 'personal-memory-update',
    domain: 'collaboration',
    summary: 'Edit a personal memory note',
    description:
      'Changes any of a personal note’s kind, content, pinned flag or `topic`; at least one field. `itemId` is from memory-get `scope: personal`. ' +
      '409 when another note of the person already says the new content. Answers `{ item }`.',
    method: 'PATCH',
    path: '/api/user/memory/[itemId]',
    params: personalMemoryParams,
    body: patchPersonalMemorySchema,
    idempotent: true,
    load: () => import('@/app/api/user/memory/[itemId]/route'),
  },
  {
    name: 'personal-memory-delete',
    domain: 'collaboration',
    summary: 'Delete a personal memory note',
    description:
      'Removes one personal note for good; it cannot be undone. `itemId` is from memory-get `scope: personal`.',
    method: 'DELETE',
    path: '/api/user/memory/[itemId]',
    params: personalMemoryParams,
    destructive: true,
    load: () => import('@/app/api/user/memory/[itemId]/route'),
  },
  {
    name: 'personal-memory-topic-rename',
    domain: 'collaboration',
    summary: 'Rename or merge a personal memory topic',
    description:
      'Moves the person’s notes from topic `from` to `to`; an existing `to` merges, `to: null` ungroups. Answers `{ moved }`.',
    method: 'PATCH',
    path: '/api/user/memory/topics',
    body: renamePersonalMemoryTopicSchema,
    idempotent: true,
    load: () => import('@/app/api/user/memory/topics/route'),
  },
  {
    name: 'personal-memory-topic-delete',
    domain: 'collaboration',
    summary: 'Delete a personal memory topic and its notes',
    description:
      'Deletes every personal note on topic `name` (from memory-get `scope: personal`), for good; it cannot be undone. ' +
      'Answers `{ removed }`. To keep the notes, use `act: topic-rename` with `to: null`.',
    method: 'DELETE',
    path: '/api/user/memory/topics',
    body: deletePersonalMemoryTopicSchema,
    destructive: true,
    load: () => import('@/app/api/user/memory/topics/route'),
  },
  {
    name: 'personal-memory-clear',
    domain: 'collaboration',
    summary: 'Delete all personal memory notes',
    description:
      'Removes every personal note of the person for good, pinned ones included; it cannot be undone. ' +
      'Notes of the project and of the organization are not touched. Answers `{ removed }`, the number of notes removed ' +
      '(0 when there were none). To remove one note use `act: delete`.',
    method: 'DELETE',
    path: '/api/user/memory',
    destructive: true,
    load: () => import('@/app/api/user/memory/route'),
  },

  {
    name: 'session-document-list',
    domain: 'collaboration',
    summary: 'List the files attached to a conversation',
    description:
      'The documents attached privately to one conversation (conversationId from conversation-get `view: list`).',
    method: 'GET',
    path: '/api/session/documents',
    query: listSessionDocumentsQuerySchema,
    load: () => import('@/app/api/session/documents/route'),
  },
  {
    name: 'session-document-delete',
    domain: 'collaboration',
    summary: 'Remove a file attached to a conversation',
    description:
      'Deletes one chat attachment (id from conversation-get `view: files`) permanently. Needs the collaborator role on the conversation.',
    method: 'DELETE',
    path: '/api/session/documents/[id]',
    params: z.object({ id: z.string().describe('The attachment’s document id, from conversation-get `view: files`.') }),
    load: () => import('@/app/api/session/documents/[id]/route'),
  },
] as const satisfies readonly AgentOperation[]
