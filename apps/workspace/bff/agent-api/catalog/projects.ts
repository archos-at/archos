import { z } from 'zod'
import {
  consistencyCheckSchema,
  generateSummaryRequestSchema,
  patchProfileSchema,
} from '@/lib/project-profile/profile-wire'
import { ProjectProfileSchema } from '@/lib/project-profile/types'
import {
  intakeBuildingRequestSchema,
  intakeDecisionsRequestSchema,
  startIntakeRequestSchema,
} from '@/lib/project-intake/types'
import { confirmCleanupSchema, proposeCleanupSchema } from '@/lib/projects/cleanup-wire'
import { createProjectSchema } from '@/lib/projects/create-project-schema'
import { projectSiteSetBodySchema } from '@/lib/site-resolution/wire'
import { addMemberSchema, listMembersQuerySchema } from '@/lib/projects/project-members-wire'
import {
  createMemorySchema,
  listMemoryQuerySchema,
  patchMemorySchema,
} from '@/lib/projects/project-memory-wire'
import { memoryTopicRenameSchema } from '@/lib/memory-topics/wire'
import { agentProjectMemoryBodySchema } from '@/lib/projects/agent-memory-wire'
import { projectPeriodSchema, projectPersonSchema } from '@/lib/projects/project-record-types'
import {
  deleteProjectSchema,
  listProjectsQuerySchema,
  projectStatusSchema,
  renameProjectSchema,
  sameAddressQuerySchema,
} from '@/lib/projects/project-wire'
import { projectScreeningOverrideSchema } from '@/lib/upload-screening/project-policy'
import type { AgentOperation } from '../operation'
import { generatedAt } from '../ai-generated-meta'
import { PRODUCT_NAME } from '@/lib/brand'

const projectParams = z.object({ id: z.string().describe('The project id, from project-list.') })

const memberParams = projectParams.extend({
  assignmentId: z
    .string()
    .describe('The role assignment id of the member, from people-list `of: project-members` (members[].roleAssignmentId).'),
})
const memoryItemParams = projectParams.extend({
  itemId: z.string().describe('The memory item id, from memory-get `scope: project` (items[].id).'),
})
const personParams = projectParams.extend({
  personId: z
    .string()
    .describe(
      'The stored person id, from project-get `view: record` (people[].id). A member nobody described yet has no id; add them first.'
    ),
})

export const projectsOperations = [
  {
    name: 'project-list',
    domain: 'projects',
    links: 'project',
    summary: 'List the projects the person can see',
    description:
      'The projects the person may open, one short row each: `id`, `name`, `status`, `projectName` (the profile’s name for it), ' +
      '`siteAddress` and dates. `nameContains` finds one by either name; `view: "full"` adds the profile (large). ' +
      'Start here: most other operations take a project id from this list.',
    method: 'GET',
    path: '/api/projects',
    query: listProjectsQuerySchema,
    spansProjects: 'always',
    load: () => import('@/app/api/projects/route'),
  },
  {
    name: 'project-get',
    domain: 'projects',
    links: 'project',
    summary: 'Read one project',
    description: 'One project by id: name, status, dates and the person’s access to it.',
    method: 'GET',
    path: '/api/projects/[id]',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/route'),
  },
  {
    name: 'project-rename',
    domain: 'projects',
    links: 'project',
    summary: 'Rename a project',
    description: 'Give a project a new name. Needs project:manage.',
    method: 'PATCH',
    path: '/api/projects/[id]',
    params: projectParams,
    body: renameProjectSchema,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/route'),
  },
  {
    name: 'project-delete',
    domain: 'projects',
    summary: 'Move a project to the recently deleted list',
    description:
      'Soft-deletes a project; it is purged after the date the response names and can be restored until then ' +
      '(project-update `set: restore`). Requires `confirmName`, the project’s exact current name, as the dialog does.',
    method: 'DELETE',
    path: '/api/projects/[id]',
    params: projectParams,
    body: deleteProjectSchema,
    load: () => import('@/app/api/projects/[id]/route'),
  },

  {
    name: 'project-create',
    domain: 'projects',
    links: 'project',
    summary: 'Create a project',
    description:
      'Creates a project in the organization and returns it with its id. Give a name; optionally the address (typed `address`), ' +
      'a description, and `setup`: `agent` (default) has ' + PRODUCT_NAME + ' read the documents afterwards, `self` leaves the profile to the intake wizard. ' +
      'State the site with `country` (`at`, `de`, `ch`, `other`) and, in Austria, `federalState`; without them, an Austrian postal code ' +
      'and place in a typed address suggest the Land for the person to confirm. ' +
      'To add a past project as a reference, pass `closing` with the outcome and months. Call project-list `list: same-address` first to avoid a duplicate. ' +
      'Next: upload documents, then project-get `view: intake` to follow the reading.',
    method: 'POST',
    path: '/api/projects',
    body: createProjectSchema,
    load: () => import('@/app/api/projects/route'),
  },
  {
    name: 'project-same-address-list',
    domain: 'projects',
    summary: 'Find projects at an address',
    description:
      'Up to three projects the person may open that sit at the given address, as `{ projects: [{ id, name, status }] }`. ' +
      'Call before project-create to warn about a duplicate. `label` is the address text; `lat` and `lon` sharpen the match.',
    method: 'GET',
    path: '/api/projects/same-address',
    query: sameAddressQuerySchema,
    spansProjects: 'always',
    load: () => import('@/app/api/projects/same-address/route'),
  },
  {
    name: 'project-overview-get',
    domain: 'projects',
    summary: 'Read a project’s overview',
    description:
      'The project’s overview as its home page shows it: profile summary, counts and the latest activity. A good first read.',
    method: 'GET',
    path: '/api/projects/[id]/overview',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/overview/route'),
  },
  {
    name: 'project-status-set',
    domain: 'projects',
    summary: 'Pause, resume or close a project',
    description:
      'Moves a project through its lifecycle: `{ status: "active" }` resumes or reopens, `"paused"` pauses, `{ status: "closed", outcome, endedOn }` closes it with its outcome ' +
      'and completion month (YYYY-MM). Needs project:manage; works on a closed project too. Answers the new status and dates. Before closing, consider project-check `check: cleanup`.',
    method: 'PUT',
    path: '/api/projects/[id]/status',
    params: projectParams,
    body: projectStatusSchema,
    load: () => import('@/app/api/projects/[id]/status/route'),
  },
  {
    name: 'project-restore',
    domain: 'projects',
    summary: 'Restore a deleted project',
    description:
      'Brings a soft-deleted project back during its grace period (see project-update `set: delete` for the purge date). ' +
      'Needs project:manage. Answers `{ status: "restored" }`.',
    method: 'POST',
    path: '/api/projects/[id]/restore',
    params: projectParams,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/restore/route'),
  },
  {
    name: 'project-reindex',
    tier: 'code',
    domain: 'projects',
    summary: 'Rebuild a project’s document index',
    description:
      'Queues a job that rebuilds the search chunks of every document in the project; answers 202 with the job id. Use when answers seem to miss documents on the shelf. Safe to repeat.',
    method: 'POST',
    path: '/api/projects/[id]/reindex',
    params: projectParams,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/reindex/route'),
  },
  {
    name: 'project-member-list',
    domain: 'projects',
    summary: 'List a project’s members',
    description:
      'The people holding a project role: `userId`, `name`, `email`, `role`, `organizationMembershipId`, `roleAssignmentId` (null when access comes through a group or an ' +
      'organization-wide right), plus `viewerUserId` and `nextCursor`. `scope: "organization"` lists everyone, `role` null for those without one. Needs project:members:manage.',
    method: 'GET',
    path: '/api/projects/[id]/members',
    params: projectParams,
    query: listMembersQuerySchema,
    load: () => import('@/app/api/projects/[id]/members/route'),
  },
  {
    name: 'project-member-add',
    domain: 'projects',
    summary: 'Add a member to a project with a role',
    description:
      'Assigns a project role (`project-viewer`, `project-contributor`, `project-editor`, `project-admin`) to an organization member, ' +
      'or an empty `roleSlug` to clear their project role. `organizationMembershipId` is members[].organizationMembershipId from people-list `of: project-members` (`scope: "organization"` for someone without a role yet), not a user id. ' +
      'Needs project:members:manage. Check the result with people-list `of: project-members`.',
    method: 'POST',
    path: '/api/projects/[id]/members',
    params: projectParams,
    body: addMemberSchema,
    idempotent: true,
    sensitivity: 'access',
    load: () => import('@/app/api/projects/[id]/members/route'),
  },
  {
    name: 'project-member-remove',
    domain: 'projects',
    summary: 'Remove a member’s project role',
    description:
      'Removes one role assignment from a project, so the person loses that access. `assignmentId` is members[].roleAssignmentId from people-list `of: project-members`. ' +
      'Needs project:members:manage. Re-adding is access-change `act: member-add`.',
    method: 'DELETE',
    path: '/api/projects/[id]/members/[assignmentId]',
    params: memberParams,
    destructive: true,
    sensitivity: 'access',
    load: () => import('@/app/api/projects/[id]/members/[assignmentId]/route'),
  },
  {
    name: 'project-memory-list',
    domain: 'projects',
    summary: 'List a project’s memory items',
    description:
      'The facts, decisions and notes ' + PRODUCT_NAME + ' keeps for the project, pinned first then newest, as `{ items, nextCursor }` (`limit` default 50; pass `nextCursor` as `cursor`). ' +
      'Pass `includeArchived: "true"` for archived ones, or `conversationId` for those noted in one conversation. `topics` counts the caller’s active items. Item ids feed memory-change `act: project-update` and `act: project-delete`.',
    method: 'GET',
    path: '/api/projects/[id]/memory',
    params: projectParams,
    query: listMemoryQuerySchema,
    load: () => import('@/app/api/projects/[id]/memory/route'),
  },
  {
    name: 'project-memory-create',
    domain: 'projects',
    summary: 'Add a memory item',
    description:
      'Writes one memory item about the project, which its members read: `kind`, `content` (one self-contained sentence, max 2000 characters), optional `confidence`, `pinned`, `topic`. ' +
      'Answers `{ item }` with its id. Needs project:memory:write. Check memory-get `scope: project` first so you do not repeat an item. ' +
      'A note about the person asking goes to personal-memory-change `act: create`, a convention for every project to `act: organization-create`. ' +
      'Never a secret (password, key, account or identity number), general building-code knowledge, or a restatement of the conversation.',
    method: 'POST',
    path: '/api/projects/[id]/memory',
    params: projectParams,
    body: createMemorySchema,
    agentBody: agentProjectMemoryBodySchema,
    load: () => import('@/app/api/projects/[id]/memory/route'),
  },
  {
    name: 'project-memory-update',
    domain: 'projects',
    summary: 'Edit a memory item',
    description:
      'Changes any of a memory item’s kind, content, status, confidence, verification, pinned flag or `topic`; at least one field. ' +
      'Set `status` to `dismissed` or `superseded` rather than deleting when the item was only wrong for now. `itemId` is from memory-get `scope: project`. Answers `{ item }`.',
    method: 'PATCH',
    path: '/api/projects/[id]/memory/[itemId]',
    params: memoryItemParams,
    body: patchMemorySchema,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/memory/[itemId]/route'),
  },
  {
    name: 'project-memory-delete',
    domain: 'projects',
    summary: 'Delete a memory item',
    description:
      'Removes one memory item for good; it cannot be undone. Prefer `act: project-update` with status `dismissed` when the item may matter later. ' +
      '`itemId` is from memory-get `scope: project`.',
    method: 'DELETE',
    path: '/api/projects/[id]/memory/[itemId]',
    params: memoryItemParams,
    destructive: true,
    load: () => import('@/app/api/projects/[id]/memory/[itemId]/route'),
  },
  {
    name: 'project-memory-topic-rename',
    domain: 'projects',
    summary: 'Rename or merge a memory topic',
    description:
      'Moves the shelf’s items from topic `from` to `to`; an existing `to` merges, `to: null` ungroups. Answers `{ moved }`. Only items the caller can see and edit. Needs project:memory:write.',
    method: 'PATCH',
    path: '/api/projects/[id]/memory/topics',
    params: projectParams,
    body: memoryTopicRenameSchema,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/memory/topics/route'),
  },
  {
    name: 'project-profile-get',
    domain: 'projects',
    summary: 'Read a project’s profile',
    description:
      'The structured project profile (facts, goals, unknowns, assumptions) with its `profileVersion` and `profileDisplay`. `unknowns` are what a person marked as not known; ' +
      'what is still open is project-get `view: intake`. Read it before project-update `set: profile-patch` or project-profile-replace.',
    method: 'GET',
    path: '/api/projects/[id]/profile',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/profile/route'),
  },
  {
    name: 'project-profile-replace',
    domain: 'projects',
    summary: 'Replace a project’s whole profile',
    description:
      'Saves the entire profile from project-get `view: profile`, edited. It overwrites everything, so prefer project-update `set: profile-patch` for a single change. ' +
      'Needs project:edit. Pass `ifMatch`: the `profileVersion` you read, sent as the If-Match header; a 409 means someone saved meanwhile: read again.',
    method: 'PUT',
    path: '/api/projects/[id]/profile',
    params: projectParams,
    body: ProjectProfileSchema,
    ifMatchHeader: true,
    load: () => import('@/app/api/projects/[id]/profile/route'),
  },
  {
    name: 'project-site-set',
    domain: 'projects',
    summary: 'Set a project’s site',
    description:
      'Pass `addressId` from knowledge-get `view: site`: the address, country, state and municipality become confirmed facts with the register ' +
      'as evidence. Or `typed`: kept unconfirmed unless exactly one register address matches. Replaces the previous site. ' +
      'Needs project:edit. Answers `{ resolution, profileVersion }`.',
    method: 'POST',
    path: '/api/projects/[id]/site',
    params: projectParams,
    body: projectSiteSetBodySchema,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/site/route'),
  },
  {
    name: 'project-profile-patch',
    domain: 'projects',
    summary: 'Change single profile entries',
    description:
      'Applies JSON-patch style operations (`add`, `replace`, `remove`) under /facts, /goals, /unknowns or /assumptions: the safer way to edit one fact. ' +
      'Pass `conversationId` when the change came out of a conversation. Needs project:edit. Answers the updated profile; read project-get `view: profile` for paths.',
    method: 'POST',
    path: '/api/projects/[id]/profile/patches',
    params: projectParams,
    body: patchProfileSchema,
    examples: [
      {
        params: { id: '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11' },
        body: {
          patch: [
            { op: 'replace', path: '/facts/building_class', value: 'GK4' },
            { op: 'remove', path: '/unknowns/0' },
          ],
        },
      },
    ],
    load: () => import('@/app/api/projects/[id]/profile/patches/route'),
  },
  {
    name: 'project-intake-definition-get',
    domain: 'projects',
    summary: 'Read the intake questionnaire',
    description:
      'The static intake questionnaire: the sections and questions, with the keys that project-intake-change `act: decide` and project-update `set: profile-patch` use. ' +
      'Read it to learn which key an answer belongs to.',
    method: 'GET',
    path: '/api/projects/[id]/intake-definition',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/intake-definition/route'),
  },
  {
    name: 'project-intake-get',
    domain: 'projects',
    summary: 'Read a project’s intake review',
    description:
      'The project setup from the documents as the person sees it: what ' + PRODUCT_NAME + ' read from the documents, the suggestions waiting for a decision, reading progress and what is still open. ' +
      'Answers `{ intake }`. Decide on suggestions with project-intake-change `act: decide`; finish with project-intake-change `act: complete`.',
    method: 'GET',
    path: '/api/projects/[id]/intake',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/intake/route'),
  },
  {
    name: 'project-intake-start',
    domain: 'projects',
    summary: 'Start ' + PRODUCT_NAME + ' reading the documents',
    description:
      'Starts a reading of the project’s documents now. `scope: "new"` reads what is unread; `"all"` starts over. A reading already running queues the next. ' +
      'Needs project:memory:write or project:edit; 409 on a closed project. Answers `{ intake }`; poll project-get `view: intake`.',
    method: 'POST',
    path: '/api/projects/[id]/intake',
    params: projectParams,
    body: startIntakeRequestSchema,
    load: () => import('@/app/api/projects/[id]/intake/route'),
  },
  {
    name: 'project-intake-decide',
    domain: 'projects',
    summary: 'Decide on intake suggestions',
    description:
      'Applies decisions on what ' + PRODUCT_NAME + ' read: `confirm` writes a suggestion (or the alternative at `alternativeIndex`), `dismiss` removes it, `answer` writes the person’s own value, ' +
      '`unknown` records the key as not known, `clear` undoes either. Keys come from project-get `view: intake`. Answers one result per decision, in order, and the intake after them.',
    method: 'POST',
    path: '/api/projects/[id]/intake/decisions',
    params: projectParams,
    body: intakeDecisionsRequestSchema,
    load: () => import('@/app/api/projects/[id]/intake/decisions/route'),
  },
  {
    name: 'project-intake-building',
    domain: 'projects',
    summary: 'Add, rename or remove a building of the project',
    description:
      'One change to the project’s buildings, for a site with several: `add` (the server assigns the id), `rename`, or `remove`, which deletes the building with every value recorded for it and is refused for the last one (409). ' +
      'Ids are `buildings` in project-get `view: intake`.',
    method: 'POST',
    path: '/api/projects/[id]/intake/buildings',
    params: projectParams,
    body: intakeBuildingRequestSchema,
    destructive: true,
    load: () => import('@/app/api/projects/[id]/intake/buildings/route'),
  },
  {
    name: 'project-intake-complete',
    domain: 'projects',
    summary: 'Finish the intake review',
    description:
      'Ends the intake review. For a past project created with a closing intent it also closes the project. Call once project-get `view: intake` shows nothing left to decide. Answers `{ intake }`.',
    method: 'POST',
    path: '/api/projects/[id]/intake/complete',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/intake/complete/route'),
  },
  {
    name: 'project-record-get',
    domain: 'projects',
    summary: 'Read the project record',
    description:
      'The project record: its period (start and completion month) and the people on it, members and former members included, with their function, company and months. ' +
      'people[].id feeds project-update `set: person-change` and project-update `set: person-erase`.',
    method: 'GET',
    path: '/api/projects/[id]/project-record',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/project-record/route'),
  },
  {
    name: 'project-period-set',
    domain: 'projects',
    summary: 'Set a project’s start month',
    description:
      'Sets the project’s start month (`startedOn`, YYYY-MM, or null to clear). The end is not set here: closing the project names it (project-update `set: status`). ' +
      'Answers the updated project record.',
    method: 'PUT',
    path: '/api/projects/[id]/project-record',
    params: projectParams,
    body: projectPeriodSchema,
    load: () => import('@/app/api/projects/[id]/project-record/route'),
  },
  {
    name: 'project-person-add',
    domain: 'projects',
    summary: 'Add a name to the project record’s people list (grants no access)',
    description:
      'Writes someone into the project record’s list of people, such as an external planner: name, optional function, company, start and end month. ' +
      'It grants no access and adds nobody to the team: who may open the project is a project role, which the person may have to set in ' + PRODUCT_NAME + ' themselves. ' +
      'No e-mail or phone is kept. Pass `userId` (people-list `of: project-members`) to describe a colleague of the office. Send all fields; null for unknown.',
    method: 'POST',
    path: '/api/projects/[id]/people',
    params: projectParams,
    body: projectPersonSchema,
    load: () => import('@/app/api/projects/[id]/people/route'),
  },
  {
    name: 'project-person-update',
    domain: 'projects',
    summary: 'Change a person on the project record',
    description:
      'Replaces one person’s entry with the body given, so send every field (name, function, company, startedOn, endedOn, userId), not only the changed one. ' +
      '`personId` is from project-get `view: record`.',
    method: 'PATCH',
    path: '/api/projects/[id]/people/[personId]',
    params: personParams,
    body: projectPersonSchema,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/people/[personId]/route'),
  },
  {
    name: 'project-person-delete',
    domain: 'projects',
    summary: 'Erase a person from the project record',
    description:
      'Erases one person’s entry from the project record; this is the data-protection erasure and cannot be undone. ' +
      'Works in a closed project too. `personId` is from project-get `view: record`.',
    method: 'DELETE',
    path: '/api/projects/[id]/people/[personId]',
    params: personParams,
    destructive: true,
    load: () => import('@/app/api/projects/[id]/people/[personId]/route'),
  },
  {
    name: 'project-upload-screening-get',
    domain: 'projects',
    summary: 'Read the project’s sensitive-data list',
    description:
      'The upload screening policy in force for this project: the office’s list and what the project adds to or removes from its name terms. ' +
      'Edit with control-change `act: project-upload-screening`.',
    method: 'GET',
    path: '/api/projects/[id]/upload-screening',
    params: projectParams,
    load: () => import('@/app/api/projects/[id]/upload-screening/route'),
  },
  {
    name: 'project-upload-screening-set',
    domain: 'projects',
    summary: 'Set the project’s sensitive name terms',
    description:
      'Saves the project’s whole override of the sensitive name terms: `addedNameTerms` and `removedNameTerms`. It replaces the earlier override, so read organization-settings-get `view: project-upload-screening` first. ' +
      'Content terms and detectors stay the office’s. Needs project:manage.',
    method: 'PUT',
    path: '/api/projects/[id]/upload-screening',
    params: projectParams,
    body: projectScreeningOverrideSchema,
    sensitivity: 'control',
    load: () => import('@/app/api/projects/[id]/upload-screening/route'),
  },
  {
    name: 'project-cleanup-propose',
    domain: 'projects',
    summary: 'Have ' + PRODUCT_NAME + ' propose what to clear out',
    description:
      'Before a project closes (clearing out): ' + PRODUCT_NAME + ' proposes which documents the finished project no longer needs, among those the person may read and write. ' +
      'Starts a paid model call, so call it once. Nothing is removed; show the proposal, then send their choice with document-update `act: cleanup`.',
    method: 'POST',
    path: '/api/projects/[id]/cleanup/proposal',
    params: projectParams,
    body: proposeCleanupSchema,
    readOnly: true,
    load: () => import('@/app/api/projects/[id]/cleanup/proposal/route'),
  },
  {
    name: 'project-cleanup-confirm',
    domain: 'projects',
    summary: 'Move the chosen documents to the bin',
    description:
      'Puts the documents the person chose (`documentIds`) into the bin, all or nothing; restorable for 14 days. ' +
      '`proposedIds` is what project-check `check: cleanup` suggested, `aiUsed` whether a proposal was used. Never send ids the person did not approve.',
    method: 'POST',
    path: '/api/projects/[id]/cleanup',
    params: projectParams,
    body: confirmCleanupSchema,
    destructive: true,
    load: () => import('@/app/api/projects/[id]/cleanup/route'),
  },
  {
    name: 'project-experience-extract',
    domain: 'projects',
    summary: 'Extract experience from a closing project',
    description:
      'Reads the project’s own documents once and stores what they say as suggestions (unconfirmed profile facts, drafted decisions in project memory) for a person to confirm or dismiss. ' +
      'Refused for a closed project. Starts a paid model call. Needs project:memory:write or project:edit.',
    method: 'POST',
    path: '/api/projects/[id]/experience',
    params: projectParams,
    idempotent: false,
    load: () => import('@/app/api/projects/[id]/experience/route'),
  },
  {
    name: 'project-consistency-check',
    domain: 'projects',
    summary: 'Check free-text answers for contradictions',
    description:
      'Asks the backend model whether the intake’s free-text answers contradict the structured ones (passed as context). Best effort: always answers `{ findings, error? }`; an error means proceed.',
    method: 'POST',
    path: '/api/projects/[id]/consistency-check',
    params: projectParams,
    body: consistencyCheckSchema,
    readOnly: true,
    load: () => import('@/app/api/projects/[id]/consistency-check/route'),
  },
  {
    name: 'project-summary-generate',
    domain: 'projects',
    summary: 'Write the project’s AI summary',
    description:
      'Generates the profile summary with the backend model, replacing the earlier one. Needs project:edit. Answers the summary. Optional `locale` ("de" or "en").',
    method: 'POST',
    path: '/api/projects/[id]/generate-summary',
    params: projectParams,
    body: generateSummaryRequestSchema,
    generatedContent: generatedAt('summary'),
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/generate-summary/route'),
  },
] as const satisfies readonly AgentOperation[]
