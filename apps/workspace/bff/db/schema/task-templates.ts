import { sql } from 'drizzle-orm'
import { check, index, jsonb, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { TemplateCadence, TemplateCategory, TemplateGroundingSlot } from '@/lib/task-templates/wire'
import type { TaskBrief } from '@/lib/tasks/brief'
import { projects } from './projects'

export const taskTemplates = pgTable(
  'task_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    category: text('category').$type<TemplateCategory>().notNull(),
    prompt: text('prompt').notNull(),
    skillName: text('skill_name'),
    grounding: jsonb('grounding').$type<TemplateGroundingSlot>().notNull(),
    brief: jsonb('brief').$type<TaskBrief>(),
    cadence: text('cadence').$type<TemplateCadence>().notNull(),
    scheduleCron: text('schedule_cron'),
    createdBy: text('created_by').notNull(),
    sourceProjectId: uuid('source_project_id').references(() => projects.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    orgCreatedIdx: index('idx_task_templates_org_created').on(table.organizationId, table.createdAt),
    nameBounded: check('task_templates_name_bounded', sql`char_length(btrim(${table.name})) BETWEEN 1 AND 200`),
    descriptionBounded: check(
      'task_templates_description_bounded',
      sql`${table.description} IS NULL OR char_length(${table.description}) <= 400`,
    ),
    categoryKnown: check(
      'task_templates_category_known',
      sql`${table.category} IN ('compare', 'check', 'plan-status', 'submission', 'report')`,
    ),
    cadenceKnown: check(
      'task_templates_cadence_known',
      sql`${table.cadence} IN ('manual', 'once', 'recurring', 'new-files')`,
    ),
    cronWithRecurring: check(
      'task_templates_cron_with_recurring',
      sql`(${table.scheduleCron} IS NOT NULL) = (${table.cadence} = 'recurring')`,
    ),
  }),
)

export type TaskTemplateRow = typeof taskTemplates.$inferSelect
