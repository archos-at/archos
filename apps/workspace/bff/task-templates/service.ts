import 'server-only'
import { desc, eq } from 'drizzle-orm'
import { captureServer } from '@/lib/analytics/posthog-server'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getDb } from '@/lib/db'
import { taskTemplates, type TaskTemplateRow } from '@/lib/db/schema/task-templates'
import type { TaskDefinition } from '@/lib/db/schema/task-model'
import * as tasks from '@/lib/tasks/repository'
import { resolvePeople } from '@/lib/sharing/directory'
import { BUILTIN_TEMPLATES } from './catalog'
import type { SaveAsTemplateInput, TaskTemplatePage, TaskTemplateView, TemplateCadence } from './wire'

const MAX_OFFICE_TEMPLATES = 200

function cadenceOf(definition: TaskDefinition): TemplateCadence {
  if (definition.scheduleCron) return 'recurring'
  if (definition.dueAt) return 'once'
  return 'manual'
}

function toView(row: TaskTemplateRow, createdByName: string | null): TaskTemplateView {
  return {
    id: row.id,
    source: 'office',
    name: row.name,
    description: row.description,
    category: row.category,
    skillName: row.skillName,
    prompt: row.prompt,
    grounding: row.grounding,
    cadence: row.cadence,
    scheduleCron: row.scheduleCron,
    createdByName,
    createdAt: row.createdAt.toISOString(),
  }
}

async function officeTemplates(organizationId: string): Promise<TaskTemplateView[]> {
  const rows = await getDb()
    .select()
    .from(taskTemplates)
    .where(eq(taskTemplates.organizationId, organizationId))
    .orderBy(desc(taskTemplates.createdAt))
    .limit(MAX_OFFICE_TEMPLATES)
  const people = await resolvePeople(organizationId, [...new Set(rows.map((row) => row.createdBy))])
  return rows.map((row) => toView(row, people.get(row.createdBy)?.name ?? null))
}

export async function listTaskTemplates(session: AuthorizedSession, projectId: string): Promise<TaskTemplatePage> {
  await requireProjectAccess(session, projectId, 'project:view')
  return { templates: [...BUILTIN_TEMPLATES, ...(await officeTemplates(session.organizationId))] }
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
  const grounding = definition.plan.grounding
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
      prompt: definition.plan.prompt,
      skillName: definition.plan.skill.name || null,
      grounding: {
        minDocuments: grounding?.documents.length ?? 0,
        guideline: grounding && grounding.guidelines.length > 0 ? 'optional' : 'none',
        guidelines: grounding?.guidelines ?? [],
      },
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
  return { template: toView(row, people.get(session.userId)?.name ?? null) }
}

