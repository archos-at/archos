import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { skillCategories } from './skill-categories'

export const PLATFORM_SKILL_DELIVERIES = ['offer', 'always'] as const
export type PlatformSkillDelivery = (typeof PLATFORM_SKILL_DELIVERIES)[number]

export const PLATFORM_SKILL_AUDIT_ACTIONS = ['create', 'update', 'files', 'import', 'publish', 'unpublish', 'delete'] as const
export type PlatformSkillAuditAction = (typeof PLATFORM_SKILL_AUDIT_ACTIONS)[number]

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value.buffer, value.byteOffset, value.byteLength),
  fromDriver: (value) => new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
})

export const platformSkills = pgTable(
  'platform_skills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    body: text('body').notNull(),
    metadata: jsonb('metadata').$type<Record<string, string>>().notNull().default({}),
    published: boolean('published').notNull().default(false),
    delivery: text('delivery').$type<PlatformSkillDelivery>().notNull().default('offer'),
    revision: text('revision').notNull().default(''),
    categoryId: uuid('category_id').references(() => skillCategories.id, {
      onDelete: 'set null',
    }),
    createdBy: text('created_by').notNull(),
    createdByEmail: text('created_by_email'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    nameIdx: uniqueIndex('idx_platform_skills_name').on(table.name),
  })
)

export const platformSkillFiles = pgTable(
  'platform_skill_files',
  {
    skillId: uuid('skill_id')
      .notNull()
      .references(() => platformSkills.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    content: bytea('content').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
    isText: boolean('is_text').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.skillId, table.path] }),
  })
)

export const platformSkillAudit = pgTable(
  'platform_skill_audit',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    skillId: uuid('skill_id'),
    skillName: text('skill_name').notNull(),
    action: text('action').$type<PlatformSkillAuditAction>().notNull(),
    revision: text('revision').notNull().default(''),
    delivery: text('delivery').$type<PlatformSkillDelivery>(),
    published: boolean('published'),
    actor: text('actor').notNull(),
    actorEmail: text('actor_email'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    skillIdx: index('idx_platform_skill_audit_skill').on(table.skillId, table.createdAt),
  })
)

export type PlatformSkillRow = typeof platformSkills.$inferSelect
export type NewPlatformSkillRow = typeof platformSkills.$inferInsert
export type PlatformSkillFileRow = typeof platformSkillFiles.$inferSelect
export type NewPlatformSkillAuditRow = typeof platformSkillAudit.$inferInsert
