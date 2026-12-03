import { foreignKey, index, integer, pgTable, primaryKey, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import type {
  PlanCheckFocus,
  PlanCheckRole,
  PlanCheckStarter,
  PlanCheckStatus,
  PointOutcome,
} from '@/lib/plan-checks/wire'

export const planChecks = pgTable(
  'plan_checks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    title: text('title').notNull(),
    purpose: text('purpose'),
    focus: text('focus').array().$type<PlanCheckFocus[]>(),
    status: text('status').$type<PlanCheckStatus>().notNull().default('planned'),
    startedBy: text('started_by').notNull(),
    startedByKind: text('started_by_kind').$type<PlanCheckStarter>().notNull(),
    confirmedBy: text('confirmed_by'),
    conversationId: text('conversation_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    summary: text('summary'),
  },
  (table) => [
    unique('plan_checks_id_organization_key').on(table.id, table.organizationId),
    unique('plan_checks_id_organization_project_key').on(table.id, table.organizationId, table.projectId),
    index('plan_checks_project_recent_idx').on(table.organizationId, table.projectId, table.createdAt.desc()),
  ]
)

export const planCheckDocuments = pgTable(
  'plan_check_documents',
  {
    checkId: uuid('check_id').notNull(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    documentId: uuid('document_id').notNull(),
    versionId: uuid('version_id').notNull(),
    position: integer('position').notNull(),
    role: text('role').$type<PlanCheckRole>().notNull(),
    pages: integer('pages').array(),
    note: text('note'),
  },
  (table) => [
    primaryKey({ name: 'plan_check_documents_pkey', columns: [table.checkId, table.documentId] }),
    foreignKey({
      name: 'plan_check_documents_check_fkey',
      columns: [table.checkId, table.organizationId, table.projectId],
      foreignColumns: [planChecks.id, planChecks.organizationId, planChecks.projectId],
    }).onDelete('cascade'),
  ]
)

export const planCheckPoints = pgTable(
  'plan_check_points',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    checkId: uuid('check_id').notNull(),
    organizationId: text('organization_id').notNull(),
    position: integer('position').notNull(),
    text: text('text').notNull(),
    outcome: text('outcome').$type<PointOutcome>().notNull().default('planned'),
    reason: text('reason'),
  },
  (table) => [
    unique('plan_check_points_position_key').on(table.checkId, table.position),
    foreignKey({
      name: 'plan_check_points_check_fkey',
      columns: [table.checkId, table.organizationId],
      foreignColumns: [planChecks.id, planChecks.organizationId],
    }).onDelete('cascade'),
  ]
)

export const planCheckFindings = pgTable(
  'plan_check_findings',
  {
    checkId: uuid('check_id').notNull(),
    organizationId: text('organization_id').notNull(),
    annotationId: uuid('annotation_id').notNull(),
  },
  (table) => [
    primaryKey({ name: 'plan_check_findings_pkey', columns: [table.checkId, table.annotationId] }),
    unique('plan_check_findings_annotation_key').on(table.annotationId),
    foreignKey({
      name: 'plan_check_findings_check_fkey',
      columns: [table.checkId, table.organizationId],
      foreignColumns: [planChecks.id, planChecks.organizationId],
    }).onDelete('cascade'),
  ]
)

export const planCheckNotRaised = pgTable(
  'plan_check_not_raised',
  {
    checkId: uuid('check_id').notNull(),
    organizationId: text('organization_id').notNull(),
    annotationId: uuid('annotation_id').notNull(),
  },
  (table) => [
    primaryKey({ name: 'plan_check_not_raised_pkey', columns: [table.checkId, table.annotationId] }),
    foreignKey({
      name: 'plan_check_not_raised_check_fkey',
      columns: [table.checkId, table.organizationId],
      foreignColumns: [planChecks.id, planChecks.organizationId],
    }).onDelete('cascade'),
  ]
)

export type PlanCheckRow = typeof planChecks.$inferSelect
export type PlanCheckDocumentRow = typeof planCheckDocuments.$inferSelect
export type PlanCheckPointRow = typeof planCheckPoints.$inferSelect
