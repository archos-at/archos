import { sql } from 'drizzle-orm'
import {
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { projects } from './projects'

export const DESIGN_SYSTEM_SCOPES = ['organization', 'project'] as const
export type DesignSystemScopeName = (typeof DESIGN_SYSTEM_SCOPES)[number]

const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => 'bytea',
  toDriver: (value) => Buffer.from(value.buffer, value.byteOffset, value.byteLength),
  fromDriver: (value) => new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
})

export const designSystems = pgTable(
  'design_systems',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    scope: text('scope').$type<DesignSystemScopeName>().notNull(),
    projectId: uuid('project_id'),
    name: text('name').notNull(),
    revision: text('revision').notNull(),
    design: jsonb('design').$type<Record<string, unknown>>().notNull(),
    readme: text('readme').notNull(),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    tenantKey: unique('design_systems_tenant_key').on(table.id, table.organizationId),
    officeIdx: uniqueIndex('design_systems_office_key')
      .on(table.organizationId)
      .where(sql`${table.scope} = 'organization'`),
    projectIdx: uniqueIndex('design_systems_project_key')
      .on(table.organizationId, table.projectId)
      .where(sql`${table.scope} = 'project'`),
    projectFk: foreignKey({
      name: 'design_systems_project_fk',
      columns: [table.projectId, table.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete('cascade'),
    scopeHolder: check(
      'design_systems_scope_holder',
      sql`(${table.scope} = 'organization' AND ${table.projectId} IS NULL) OR (${table.scope} = 'project' AND ${table.projectId} IS NOT NULL)`
    ),
    nameBounded: check('design_systems_name_bounded', sql`char_length(${table.name}) BETWEEN 1 AND 120`),
    revisionHex: check('design_systems_revision_hex', sql`${table.revision} ~ '^[0-9a-f]{64}$'`),
    designObject: check('design_systems_design_object', sql`jsonb_typeof(${table.design}) = 'object'`),
  })
)

export const designSystemFiles = pgTable(
  'design_system_files',
  {
    designSystemId: uuid('design_system_id').notNull(),
    organizationId: text('organization_id').notNull(),
    path: text('path').notNull(),
    content: bytea('content').notNull(),
    size: integer('size').notNull(),
    sha256: text('sha256').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.designSystemId, table.path] }),
    systemFk: foreignKey({
      name: 'design_system_files_system_fk',
      columns: [table.designSystemId, table.organizationId],
      foreignColumns: [designSystems.id, designSystems.organizationId],
    }).onDelete('cascade'),
    organizationIdx: index('design_system_files_organization_idx').on(table.organizationId),
    sizeBounded: check('design_system_files_size_bounded', sql`${table.size} = octet_length(${table.content}) AND ${table.size} <= 33554432`),
  })
)

export type DesignSystemRow = typeof designSystems.$inferSelect
export type NewDesignSystemRow = typeof designSystems.$inferInsert
export type DesignSystemFileRow = typeof designSystemFiles.$inferSelect
