import 'server-only'
import { memberReader } from '@/lib/documents/visibility'
import { normalizeGrounding, type TaskGrounding } from '@/lib/tasks/grounding'
import {
  groundingDocumentIds,
  groundingViewOf,
  readableDocuments,
  requireGroundingReadable,
  type ReadableDocument,
} from '@/lib/tasks/grounding-store'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { TaskDefinition } from '@/lib/db/schema/task-model'
import type { TaskView } from '@/lib/tasks/task-wire'
import { promptOf, templateLinkOf, templatesFor, type FollowedTemplates } from '@/lib/task-templates/follow'

export type Readable = Map<string, ReadableDocument>

export function toTaskView(
  definition: TaskDefinition,
  readable: Readable = new Map(),
  templates: FollowedTemplates = new Map(),
): TaskView {
  const skill = definition.plan.skill
  return {
    id: definition.id,
    projectId: definition.projectId,
    name: definition.title,
    prompt: promptOf(definition.plan, templates),
    skillName: skill && skill.name ? skill.name : null,
    output: 'chat',
    dataSources: definition.plan.dataSources,
    enabled: definition.enabled,
    scheduleCron: definition.scheduleCron,
    scheduleTimezone: definition.scheduleTimezone,
    dueAt: definition.dueAt?.toISOString() ?? null,
    nextRunAt: definition.nextRunAt?.toISOString() ?? null,
    lastRunAt: definition.lastRunAt?.toISOString() ?? null,
    createdBy: definition.requesterUserId,
    createdAt: definition.createdAt.toISOString(),
    updatedAt: definition.updatedAt.toISOString(),
    grounding: groundingViewOf(definition.plan.grounding, readable),
    pinnedAt: definition.pinnedAt?.toISOString() ?? null,
    templateId: definition.plan.templateId ?? null,
    template: templateLinkOf(definition.plan, templates),
  }
}

export function readableFor(organizationId: string, userId: string, groundings: (TaskGrounding | null | undefined)[]): Promise<Readable> {
  return readableDocuments(organizationId, memberReader(userId), groundings.flatMap(groundingDocumentIds))
}

export async function checkedGrounding(
  session: AuthorizedSession,
  projectId: string,
  input: TaskGrounding | null | undefined,
): Promise<{ grounding: TaskGrounding | null; readable: Readable }> {
  const grounding = normalizeGrounding(input)
  if (!grounding) return { grounding: null, readable: new Map() }
  const readable = await readableFor(session.organizationId, session.userId, [grounding])
  requireGroundingReadable(grounding, readable, projectId)
  return { grounding, readable }
}

export async function taskViewFor(session: AuthorizedSession, definition: TaskDefinition): Promise<TaskView> {
  const [readable, templates] = await Promise.all([
    readableFor(session.organizationId, session.userId, [definition.plan.grounding]),
    templatesFor(session.organizationId, [definition.plan]),
  ])
  return toTaskView(definition, readable, templates)
}
