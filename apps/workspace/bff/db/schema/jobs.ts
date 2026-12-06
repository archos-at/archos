import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { projects } from './projects'
import { skillCategories } from './skill-categories'

export const SKILL_ORIGINS = ['org', 'platform-clone'] as const
export type SkillOrigin = (typeof SKILL_ORIGINS)[number]

export const SKILL_SCOPES = ['organization', 'project', 'user'] as const
export type SkillScope = (typeof SKILL_SCOPES)[number]

export const JOB_OUTPUTS = ['chat'] as const
export type JobOutput = (typeof JOB_OUTPUTS)[number]

export const skills = pgTable(
  'skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    body: text('body').notNull(),
    metadata: jsonb('metadata').$type<Record<string, string>>().notNull().default({}),
    origin: text('origin').$type<SkillOrigin>().notNull().default('org'),
    scope: text('scope').$type<SkillScope>().notNull().default('organization'),
    projectId: uuid('project_id'),
    ownerUserId: text('owner_user_id'),
    clonedFrom: text('cloned_from'),
    categoryId: uuid('category_id').references(() => skillCategories.id, {
      onDelete: 'set null',
    }),
    enabled: boolean('enabled').notNull().default(true),
    createdBy: text('created_by').notNull(),
    createdByEmail: text('created_by_email'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    orgNameIdx: uniqueIndex('idx_skills_org_name')
      .on(table.organizationId, table.name)
      .where(sql`${table.scope} = 'organization'`),
    projectNameIdx: uniqueIndex('idx_skills_project_name')
      .on(table.organizationId, table.projectId, table.name)
      .where(sql`${table.scope} = 'project'`),
    userNameIdx: uniqueIndex('idx_skills_user_name')
      .on(table.organizationId, table.ownerUserId, table.name)
      .where(sql`${table.scope} = 'user'`),
    projectFk: foreignKey({
      name: 'skills_project_fk',
      columns: [table.projectId, table.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete('cascade'),
    scopeHolder: check(
      'skills_scope_holder',
      sql`(${table.scope} = 'organization' AND ${table.projectId} IS NULL AND ${table.ownerUserId} IS NULL) OR (${table.scope} = 'project' AND ${table.projectId} IS NOT NULL AND ${table.ownerUserId} IS NULL) OR (${table.scope} = 'user' AND ${table.ownerUserId} IS NOT NULL AND ${table.projectId} IS NULL)`
    ),
    orgIdx: index('idx_skills_organization_id').on(table.organizationId),
  })
)

export type Skill = typeof skills.$inferSelect
export type NewSkill = typeof skills.$inferInsert
