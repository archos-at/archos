import 'server-only'
import type { Locale } from '@/i18n/config'
import { AGENT_REFUSAL_LOCALE, confinementRefusal } from '@/lib/conversations/restricted-egress'
import { readableBasis, runBasisReader, sessionBasisReader, withKeptHidden } from '@/lib/tasks/basis-access'
import { approverNames, briefViewOf, type ApproverNames } from '@/lib/tasks/brief-view'
import { normalizeGrounding, type TaskGrounding } from '@/lib/tasks/grounding'
import {
  groundingViewOf,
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
  approvers: ApproverNames = new Map(),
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
    brief: briefViewOf(definition, approvers),
    pinnedAt: definition.pinnedAt?.toISOString() ?? null,
    templateId: definition.plan.templateId ?? null,
    template: templateLinkOf(definition.plan, templates),
  }
}

export async function checkedGrounding(
  session: AuthorizedSession,
  projectId: string,
  input: TaskGrounding | null | undefined,
  locale: Locale = AGENT_REFUSAL_LOCALE,
): Promise<{ grounding: TaskGrounding | null; readable: Readable }> {
  const grounding = normalizeGrounding(input)
  if (!grounding) return { grounding: null, readable: new Map() }
  const readable = await readableBasis(sessionBasisReader(session, projectId), [grounding])
  requireGroundingReadable(grounding, readable, projectId)
  const ofRun = await readableBasis(runBasisReader(session.organizationId, session.userId, projectId), [grounding])
  if ([...readable.keys()].some((id) => !ofRun.has(id))) throw confinementRefusal('taskBasis', locale)
  return { grounding, readable }
}

export async function editedGrounding(
  session: AuthorizedSession,
  projectId: string,
  input: TaskGrounding | null | undefined,
  stored: TaskGrounding | null | undefined,
  locale?: Locale,
): Promise<TaskGrounding | null> {
  const { grounding } = await checkedGrounding(session, projectId, input, locale)
  return withKeptHidden(sessionBasisReader(session, projectId), grounding, stored)
}

export async function taskViewFor(session: AuthorizedSession, definition: TaskDefinition): Promise<TaskView> {
  const [readable, templates, approvers] = await Promise.all([
    readableBasis(sessionBasisReader(session, definition.projectId), [definition.plan.grounding]),
    templatesFor(session.organizationId, [definition.plan]),
    approverNames(session.organizationId, [definition]),
  ])
  return toTaskView(definition, readable, templates, approvers)
}
