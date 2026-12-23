import {
  AGENT_DOMAINS,
  type AgentOperation,
  type DoorOperation,
  OFFICE_SHELF,
  type OperationExample,
} from '../operation'
import {
  MERGED_OPERATIONS,
  type MergedOperationName,
  VARIANTS_OF_ROUTES,
  type VariantRouteName,
  findMergedOperation,
  variantOfRoute,
} from './merged'
import { baseKnowledgeOperations } from './base-knowledge'
import { baseKnowledgeTimeOperations } from './base-knowledge-time'
import { knowledgeContextOperations } from './knowledge-context'
import { bimOperations } from './bim'
import { cadOperations } from './cad'
import { binOperations } from './bins'
import { collaborationOperations } from './collaboration'
import { consultOperations } from './consult'
import { crossProjectOperations } from './cross-project'
import { connectorOperations } from './connectors'
import { conversationsOperations } from './conversations'
import { designSystemOperations } from './design-systems'
import { documentRoomOperations } from './document-rooms'
import { documentsOperations } from './documents'
import { foldersOperations } from './folders'
import { personalShelfOperations } from './personal-shelf'
import { knowledgeOperations } from './knowledge'
import { mailOperations } from './mail'
import { organizationOperations } from './organization'
import { organizationInvitationOperations } from './organization-invitations'
import { platformOperations } from './platform'
import { platformKnowledgeOperations } from './platform-knowledge'
import { platformSkillOperations } from './platform-skills'
import { platformSourceOperations } from './platform-sources'
import { projectIntakeReadingOperations } from './project-intake-reading'
import { projectsOperations } from './projects'
import { releaseNotesOperations } from './release-notes'
import { reviewOperations } from './review'
import { pageOperations } from './pages'
import { versionDraftOperations } from './version-drafts'
import { annotationPhotoOperations } from './annotation-photos'
import { modelMarkOperations } from './model-marks'
import { reviewGuestOperations } from './review-guests'
import { sheetRevisionOperations } from './sheet-revisions'
import { drawingReviewOperations } from './drawing-reviews'
import { reviewMeetingOperations } from './review-meetings'
import { sitePhotoOperations } from './site-photos'
import { savedSearchOperations } from './saved-searches'
import { projectIssueOperations } from './project-issues'
import { skillsOperations } from './skills'
import { tasksOperations } from './tasks'

export type OperationName = (
  | typeof projectsOperations
  | typeof projectIntakeReadingOperations
  | typeof documentsOperations
  | typeof savedSearchOperations
  | typeof projectIssueOperations
  | typeof foldersOperations
  | typeof binOperations
  | typeof personalShelfOperations
  | typeof mailOperations
  | typeof reviewOperations
  | typeof versionDraftOperations
  | typeof pageOperations
  | typeof annotationPhotoOperations
  | typeof reviewGuestOperations
  | typeof sheetRevisionOperations
  | typeof drawingReviewOperations
  | typeof documentRoomOperations
  | typeof reviewMeetingOperations
  | typeof sitePhotoOperations
  | typeof conversationsOperations
  | typeof connectorOperations
  | typeof consultOperations
  | typeof crossProjectOperations
  | typeof collaborationOperations
  | typeof tasksOperations
  | typeof skillsOperations
  | typeof knowledgeOperations
  | typeof baseKnowledgeOperations
  | typeof baseKnowledgeTimeOperations
  | typeof knowledgeContextOperations
  | typeof bimOperations
  | typeof cadOperations
  | typeof modelMarkOperations
  | typeof organizationOperations
  | typeof organizationInvitationOperations
  | typeof designSystemOperations
  | typeof releaseNotesOperations
  | typeof platformOperations
  | typeof platformKnowledgeOperations
  | typeof platformSkillOperations
  | typeof platformSourceOperations
)[number]['name']

const unordered: readonly AgentOperation[] = [
  ...projectsOperations,
  ...projectIntakeReadingOperations,
  ...documentsOperations,
  ...savedSearchOperations,
  ...projectIssueOperations,
  ...foldersOperations,
  ...binOperations,
  ...personalShelfOperations,
  ...mailOperations,
  ...reviewOperations,
  ...versionDraftOperations,
  ...pageOperations,
  ...annotationPhotoOperations,
  ...reviewGuestOperations,
  ...sheetRevisionOperations,
  ...drawingReviewOperations,
  ...documentRoomOperations,
  ...reviewMeetingOperations,
  ...sitePhotoOperations,
  ...conversationsOperations,
  ...connectorOperations,
  ...consultOperations,
  ...crossProjectOperations,
  ...collaborationOperations,
  ...tasksOperations,
  ...skillsOperations,
  ...knowledgeOperations,
  ...baseKnowledgeOperations,
  ...baseKnowledgeTimeOperations,
  ...knowledgeContextOperations,
  ...bimOperations,
  ...cadOperations,
  ...modelMarkOperations,
  ...organizationOperations,
  ...organizationInvitationOperations,
  ...designSystemOperations,
  ...releaseNotesOperations,
  ...platformOperations,
  ...platformKnowledgeOperations,
  ...platformSkillOperations,
  ...platformSourceOperations,
]

export const AGENT_OPERATIONS: readonly AgentOperation[] = [...unordered].sort(
  (a, b) =>
    AGENT_DOMAINS.indexOf(a.domain) - AGENT_DOMAINS.indexOf(b.domain) || a.name.localeCompare(b.name),
)

const byName = new Map(AGENT_OPERATIONS.map((op) => [op.name, op]))

export type DoorOperationName = Exclude<OperationName, VariantRouteName> | MergedOperationName

export const DOOR_OPERATIONS: readonly DoorOperation[] = [
  ...AGENT_OPERATIONS.filter((op) => !VARIANTS_OF_ROUTES.has(op.name)),
  ...MERGED_OPERATIONS,
].sort(
  (a, b) =>
    AGENT_DOMAINS.indexOf(a.domain) - AGENT_DOMAINS.indexOf(b.domain) || a.name.localeCompare(b.name),
)


export interface RenamedWithInput {
  readonly to: string
  readonly input: OperationExample
  readonly rewrite?: (given: OperationExample) => OperationExample
}

const OFFICE_QUERY = { query: { scope: 'office_shelf' } } as const
const OFFICE_BODY = { body: { scope: 'office_shelf' } } as const

const DOCUMENTS_ONLY = { kinds: ['document'], facets: false } as const

function documentSearchInput(given: OperationExample): OperationExample {
  const { q, topK, projectId, scope, ...rest } = (given.body ?? {}) as Record<string, unknown>
  return {
    query: { ...(projectId === undefined ? {} : { projectId }), ...(scope === undefined ? {} : { scope }), ...given.query },
    body: { ...rest, ...(q === undefined ? {} : { text: q }), ...(topK === undefined ? {} : { limit: topK }) },
  }
}

// Remove after the December 2026 release (2026-12-31), with `RENAMED_BACKEND_OPERATIONS` in `policy.ts`.
export const RENAMED_OPERATIONS: Readonly<Record<string, string | RenamedWithInput>> = {
  'job-list': 'task-list',
  'job-get': 'task-get',
  'job-create': 'task-create',
  'job-update': 'task-update',
  'job-delete': 'task-delete',
  'job-run': 'task-run-start',
  'job-run-list': 'project-task-run-list',
  'task-run-list': 'project-task-run-list',
  'task-review': 'task-run-review',
  'run-get': 'task-run-get',
  'run-cancel': 'task-run-cancel',
  'run-document-add': 'task-run-document-add',
  'run-write-now': 'task-run-write-now',
  'document-quarantine-release': 'document-quarantine-allow',
  'document-quarantine-release-request': 'document-quarantine-allow-request',
  'project-document-list': 'document-list',
  'office-shelf-document-list': { to: 'document-list', input: OFFICE_QUERY },
  'office-shelf-document-summary': { to: 'document-summary-get', input: OFFICE_QUERY },
  'office-shelf-document-lookup': { to: 'document-by-name-resolve', input: OFFICE_BODY },
  'office-shelf-document-name-probe': { to: 'document-name-match', input: OFFICE_BODY },
  'office-shelf-document-revision-probe': { to: 'document-revision-candidates', input: OFFICE_BODY },
  'office-shelf-document-search': {
    to: 'workspace-search',
    input: { query: { scope: 'office_shelf' }, body: DOCUMENTS_ONLY },
    rewrite: documentSearchInput,
  },
  'document-search': { to: 'workspace-search', input: { body: DOCUMENTS_ONLY }, rewrite: documentSearchInput },
  'office-shelf-document-upload': { to: 'document-upload', input: { body: { fields: { scope: 'office_shelf' } } } },
  'office-shelf-document-delete': 'document-delete',
  'document-version-file-get': 'document-file-get',
  'piloti-ask-create': 'agent-ask-create',
  'piloti-ask-get': 'agent-ask-get',
  'piloti-ask-cancel': 'agent-ask-cancel',
  'piloti-change-undo': 'agent-change-undo',
}

export function renamedTo(name: string): string | undefined {
  const renamed = RENAMED_OPERATIONS[name]
  return typeof renamed === 'string' ? renamed : renamed?.to
}

export function renamedFromNotice(name: string): string | undefined {
  const to = renamedTo(name)
  return to && to !== name ? `"${name}" is now ${to}; call ${to} instead.` : undefined
}

export function findDoorOperation(name: string): DoorOperation | undefined {
  return findMergedOperation(name) ?? findOperation(name)
}

export interface DoorCall {
  readonly name: string
  readonly input: Readonly<Record<string, string>>
}

export function doorCallOf(route: string): DoorCall {
  const of = variantOfRoute(route)
  const merged = of && findMergedOperation(of.operation)
  if (!of || !merged) return { name: route, input: {} }
  const input: Record<string, string> = { [merged.discriminator]: of.variant }
  if (of.shelf === 'office') input.shelf = OFFICE_SHELF
  return { name: merged.name, input }
}

export function doorNameOf(route: string): string {
  const { name, input } = doorCallOf(route)
  const values = Object.entries(input).map(([key, value]) => ` \`${key}: ${value}\``)
  return `${name}${values.join('')}`
}

export function findOperation(name: string): AgentOperation | undefined {
  const current = byName.get(name)
  if (current) return current
  const renamed = RENAMED_OPERATIONS[name]
  if (typeof renamed !== 'object') return byName.get(renamed ?? '')
  const op = byName.get(renamed.to)
  return op && { ...op, inputDefaults: renamed.input, ...(renamed.rewrite ? { rewriteInput: renamed.rewrite } : {}) }
}

export {
  MERGED_OPERATIONS,
  isVariantRoute,
  routeNamesOf,
  findMergedOperation,
  variantKeyOfRoute,
  variantOfRoute,
  type MergedOperationName,
  type VariantKey,
  type VariantRouteName,
} from './merged'
