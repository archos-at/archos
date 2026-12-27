import 'server-only'
import { and, count, desc, eq, isNotNull, sql } from 'drizzle-orm'
import { captureServer } from '@/lib/analytics/posthog-server'
import { ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageSkills } from '@/lib/authz/organizations'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getDb } from '@/lib/db'
import { taskTemplates, type TaskTemplateRow } from '@/lib/db/schema/task-templates'
import { taskDefinitions, type TaskDefinition } from '@/lib/db/schema/task-model'
import { requireMaySeeSubject } from '@/lib/tasks/subject-access'
import * as tasks from '@/lib/tasks/repository'
import { resolvePeople } from '@/lib/sharing/directory'
import { BUILTIN_TEMPLATES } from './catalog'
import { isUuid } from '@/lib/ids'
import { detachFollowers, promptOf, templatesFor } from './follow'
import { TEMPLATE_PAGE_MAX_LIMIT, type EditTemplateInput, type SaveAsTemplateInput, type TaskTemplatePage, type TaskTemplateView, type TemplateCadence, type TemplateListQuery } from './wire'

const MAX_OFFICE_TEMPLATES = 200

function cadenceOf(definition: TaskDefinition): TemplateCadence {
  if (definition.scheduleCron) return 'recurring'
  if (definition.dueAt) return 'once'
  return 'manual'
}

type TemplateEditor = Pick<AuthorizedSession, 'userId' | 'role' | 'permissions'>

export function mayEditTemplate(session: TemplateEditor, createdBy: string): boolean {
  return createdBy === session.userId || canManageSkills(session)
}

interface ViewContext {
  createdByName: string | null
  canEdit: boolean
  usedBy: number
}

function toView(row: TaskTemplateRow, context: ViewContext): TaskTemplateView {
  return {
    id: row.id,
    source: 'office',
    name: row.name,
    description: row.description,
    category: row.category,
    skillName: row.skillName,
    prompt: row.prompt,
    grounding: row.grounding,
    brief: row.brief,
    cadence: row.cadence,
    scheduleCron: row.scheduleCron,
    createdByName: context.createdByName,
    createdAt: row.createdAt.toISOString(),
    canEdit: context.canEdit,
    usedBy: context.usedBy,
  }
}

async function usageByTemplate(organizationId: string): Promise<Map<string, number>> {
  const templateId = sql<string>`${taskDefinitions.plan}->>'templateId'`
  const rows = await getDb()
    .select({ templateId, uses: count() })
    .from(taskDefinitions)
    .where(and(eq(taskDefinitions.organizationId, organizationId), isNotNull(templateId)))
    .groupBy(templateId)
  return new Map(rows.map((row) => [row.templateId, Number(row.uses)]))
}

async function officeTemplates(session: AuthorizedSession, usage: Map<string, number>): Promise<TaskTemplateView[]> {
  const rows = await getDb()
    .select()
    .from(taskTemplates)
    .where(eq(taskTemplates.organizationId, session.organizationId))
    .orderBy(desc(taskTemplates.createdAt))
    .limit(MAX_OFFICE_TEMPLATES)
  const people = await resolvePeople(session.organizationId, [...new Set(rows.map((row) => row.createdBy))])
  return rows.map((row) =>
    toView(row, {
      createdByName: people.get(row.createdBy)?.name ?? null,
      canEdit: mayEditTemplate(session, row.createdBy),
      usedBy: usage.get(row.id) ?? 0,
    }),
  )
}

export async function listTaskTemplates(
  session: AuthorizedSession,
  projectId: string,
  { limit, cursor }: TemplateListQuery = { limit: TEMPLATE_PAGE_MAX_LIMIT },
): Promise<TaskTemplatePage> {
  await requireProjectAccess(session, projectId, 'project:view')
  const usage = await usageByTemplate(session.organizationId)
  const builtin = BUILTIN_TEMPLATES.map((template) => ({ ...template, usedBy: usage.get(template.id) ?? 0 }))
  const all = [...builtin, ...(await officeTemplates(session, usage))]
  const start = cursor ? Number(cursor) : 0
  const end = start + limit
  return { templates: all.slice(start, end), nextCursor: end < all.length ? String(end) : null }
}

async function editableTemplate(session: AuthorizedSession, templateId: string): Promise<TaskTemplateRow> {
  const [row] = isUuid(templateId)
    ? await getDb()
        .select()
        .from(taskTemplates)
        .where(and(eq(taskTemplates.id, templateId), eq(taskTemplates.organizationId, session.organizationId)))
        .limit(1)
    : []
  if (!row) throw new NotFoundError('Template not found.')
  if (!mayEditTemplate(session, row.createdBy)) {
    throw new ForbiddenError('Only whoever saved this template, or someone who manages the office’s skills, may change it.')
  }
  return row
}

export async function editTaskTemplate(
  session: AuthorizedSession,
  projectId: string,
  templateId: string,
  input: EditTemplateInput,
): Promise<{ template: TaskTemplateView }> {
  await requireProjectAccess(session, projectId, 'project:view')
  const current = await editableTemplate(session, templateId)
  const [row] = await getDb()
    .update(taskTemplates)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description || null } : {}),
      ...(input.category !== undefined ? { category: input.category } : {}),
      ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
      updatedAt: new Date(),
    })
    .where(eq(taskTemplates.id, current.id))
    .returning()
  captureServer({
    event: 'task_template_edited',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { template_id: row.id, prompt_changed: input.prompt !== undefined && input.prompt !== current.prompt },
  })
  const [people, usage] = await Promise.all([
    resolvePeople(session.organizationId, [row.createdBy]),
    usageByTemplate(session.organizationId),
  ])
  return {
    template: toView(row, {
      createdByName: people.get(row.createdBy)?.name ?? null,
      canEdit: true,
      usedBy: usage.get(row.id) ?? 0,
    }),
  }
}

export async function deleteTaskTemplate(session: AuthorizedSession, projectId: string, templateId: string): Promise<void> {
  await requireProjectAccess(session, projectId, 'project:view')
  const current = await editableTemplate(session, templateId)
  await detachFollowers(session.organizationId, current.id, current.prompt)
  await getDb().delete(taskTemplates).where(eq(taskTemplates.id, current.id))
  captureServer({
    event: 'task_template_deleted',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { template_id: current.id },
  })
}

export async function saveTaskAsTemplate(
  session: AuthorizedSession,
  projectId: string,
  taskId: string,
  input: SaveAsTemplateInput,
): Promise<{ template: TaskTemplateView }> {
  await requireProjectAccess(session, projectId, 'project:skills:manage')
  const definition = await tasks.findDefinition(taskId, session.organizationId)
  if (!definition || definition.projectId !== projectId) throw new NotFoundError('Task not found.')
  await requireMaySeeSubject(session, projectId, definition, 'Task not found.')
  const grounding = definition.plan.grounding
  const prompt = promptOf(definition.plan, await templatesFor(session.organizationId, [definition.plan]))
  const from = definition.plan.templateId
    ? BUILTIN_TEMPLATES.find((template) => template.id === definition.plan.templateId)
    : undefined
  const [row] = await getDb()
    .insert(taskTemplates)
    .values({
      organizationId: session.organizationId,
      name: input.name ?? definition.title,
      description: input.description ?? null,
      category: input.category ?? from?.category ?? 'check',
      prompt,
      skillName: definition.plan.skill.name || null,
      grounding: {
        minDocuments: grounding?.documents.length ?? 0,
        guideline: grounding && grounding.guidelines.length > 0 ? 'optional' : 'none',
        guidelines: grounding?.guidelines ?? [],
      },
      brief: definition.plan.brief ? { ...definition.plan.brief, approverUserId: null, folder: null, missing: [], scope: 'project' } : null,
      cadence: cadenceOf(definition),
      scheduleCron: definition.scheduleCron,
      createdBy: session.userId,
      sourceProjectId: projectId,
    })
    .returning()
  captureServer({
    event: 'task_template_saved',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { job_id: taskId, template_id: row.id },
  })
  const people = await resolvePeople(session.organizationId, [session.userId])
  return { template: toView(row, { createdByName: people.get(session.userId)?.name ?? null, canEdit: true, usedBy: 0 }) }
}
