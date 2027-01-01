import {
  AGENT_DOMAINS,
  type AgentOperation,
  type DoorOperation,
  OFFICE_SHELF,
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
import { planDrawingOperations } from './plan-drawings'
import { documentsOperations } from './documents'
import { linkImportOperations } from './link-import'
import { fileServerOperations } from './file-servers'
import { foldersOperations } from './folders'
import { personalShelfOperations } from './personal-shelf'
import { knowledgeOperations } from './knowledge'
import { mailOperations } from './mail'
import { mailTopicOperations } from './mail-topics'
import { organizationOperations } from './organization'
import { organizationInvitationOperations } from './organization-invitations'
import { platformOperations } from './platform'
import { platformKnowledgeOperations } from './platform-knowledge'
import { platformSkillOperations } from './platform-skills'
import { platformSourceOperations } from './platform-sources'
import { projectIntakeReadingOperations } from './project-intake-reading'
import { projectsOperations } from './projects'
import { helpOperations } from './help'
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
import { projectDecisionOperations } from './project-decisions'
import { projectIssueOperations } from './project-issues'
import { skillsOperations } from './skills'
import { tasksOperations } from './tasks'

const unordered = [
  ...projectsOperations,
  ...projectIntakeReadingOperations,
  ...documentsOperations,
  ...linkImportOperations,
  ...savedSearchOperations,
  ...projectDecisionOperations,
  ...projectIssueOperations,
  ...foldersOperations,
  ...fileServerOperations,
  ...binOperations,
  ...personalShelfOperations,
  ...mailOperations,
  ...mailTopicOperations,
  ...reviewOperations,
  ...versionDraftOperations,
  ...pageOperations,
  ...annotationPhotoOperations,
  ...reviewGuestOperations,
  ...sheetRevisionOperations,
  ...drawingReviewOperations,
  ...documentRoomOperations,
  ...planDrawingOperations,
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
  ...helpOperations,
  ...releaseNotesOperations,
  ...platformOperations,
  ...platformKnowledgeOperations,
  ...platformSkillOperations,
  ...platformSourceOperations,
] as const satisfies readonly AgentOperation[]

export type OperationName = (typeof unordered)[number]['name']

export const AGENT_OPERATIONS: readonly AgentOperation[] = [...(unordered as readonly AgentOperation[])].sort(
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
  return byName.get(name)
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
