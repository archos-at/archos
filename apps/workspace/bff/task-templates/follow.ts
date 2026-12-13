import 'server-only'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { captureServer } from '@/lib/analytics/posthog-server'
import { ConflictError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getDb } from '@/lib/db'
import { taskTemplates } from '@/lib/db/schema/task-templates'
import { taskDefinitions, type TaskDefinition, type TaskPlan } from '@/lib/db/schema/task-model'
import type { TaskTemplateLink } from '@/lib/tasks/task-wire'
import { BUILTIN_TEMPLATES } from './catalog'
import type { TemplateSource } from './wire'

export interface FollowedTemplate {
  id: string
  name: string
  source: TemplateSource
  prompt: string
}

export type FollowedTemplates = Map<string, FollowedTemplate>

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function templatesFor(organizationId: string, plans: Pick<TaskPlan, 'templateId'>[]): Promise<FollowedTemplates> {
  const ids = [...new Set(plans.map((plan) => plan.templateId).filter((id): id is string => Boolean(id)))]
  const found: FollowedTemplates = new Map()
  for (const template of BUILTIN_TEMPLATES) {
    if (ids.includes(template.id)) found.set(template.id, { id: template.id, name: template.name, source: 'builtin', prompt: template.prompt })
  }
  const office = ids.filter((id) => UUID.test(id))
  if (office.length === 0) return found
  const rows = await getDb()
    .select({ id: taskTemplates.id, name: taskTemplates.name, prompt: taskTemplates.prompt })
    .from(taskTemplates)
    .where(and(eq(taskTemplates.organizationId, organizationId), inArray(taskTemplates.id, office)))
  for (const row of rows) found.set(row.id, { ...row, source: 'office' })
  return found
}

function followed(plan: TaskPlan, templates: FollowedTemplates): FollowedTemplate | undefined {
  return plan.templateId && !plan.customized ? templates.get(plan.templateId) : undefined
}

export function promptOf(plan: TaskPlan, templates: FollowedTemplates): string {
  return followed(plan, templates)?.prompt ?? plan.prompt
}

export function templateLinkOf(plan: TaskPlan, templates: FollowedTemplates): TaskTemplateLink | null {
  const template = plan.templateId ? templates.get(plan.templateId) : undefined
  if (!template) return null
  return { id: template.id, name: template.name, source: template.source, follows: !plan.customized }
}

export async function withFollowedPrompt(definition: TaskDefinition): Promise<TaskDefinition> {
  if (!definition.plan.templateId || definition.plan.customized) return definition
  const templates = await templatesFor(definition.organizationId, [definition.plan])
  return { ...definition, plan: { ...definition.plan, prompt: promptOf(definition.plan, templates) } }
}

export function samePrompt(a: string, b: string): boolean {
  return a.trim() === b.trim()
}

export async function detachFollowers(organizationId: string, templateId: string, prompt: string): Promise<void> {
  const plan = taskDefinitions.plan
  await getDb()
    .update(taskDefinitions)
    .set({ plan: sql`${plan} || jsonb_build_object('prompt', ${prompt}::text, 'customized', true)`, updatedAt: new Date() })
    .where(
      and(
        eq(taskDefinitions.organizationId, organizationId),
        sql`${plan}->>'templateId' = ${templateId}`,
        sql`coalesce((${plan}->>'customized')::boolean, false) = false`,
      ),
    )
}

export async function planAfterPromptPatch(
  organizationId: string,
  plan: TaskPlan,
  patch: { prompt?: string; followTemplate?: true },
): Promise<TaskPlan> {
  const templates = plan.templateId ? await templatesFor(organizationId, [plan]) : new Map()
  if (patch.followTemplate) {
    const template = plan.templateId ? templates.get(plan.templateId) : undefined
    if (!template) throw new ConflictError('This task no longer has a template to follow.')
    return { ...plan, prompt: template.prompt, customized: false }
  }
  if (patch.prompt === undefined || samePrompt(patch.prompt, promptOf(plan, templates))) return plan
  return plan.templateId ? { ...plan, prompt: patch.prompt, customized: true } : { ...plan, prompt: patch.prompt }
}

export function captureTemplateLink(session: AuthorizedSession, before: TaskDefinition, after: TaskDefinition): void {
  if (!after.plan.templateId || Boolean(before.plan.customized) === Boolean(after.plan.customized)) return
  captureServer({
    event: after.plan.customized ? 'task_template_customized' : 'task_template_followed',
    distinctId: session.userId,
    organizationId: session.organizationId,
    properties: { job_id: after.id, template_id: after.plan.templateId },
  })
}
