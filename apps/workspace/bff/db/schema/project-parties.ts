import { sql } from 'drizzle-orm'
import { check, foreignKey, index, pgTable, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import type { PartyAddressKind, PartyRoleKey } from '@/lib/project-parties/party-vocabulary'
import { projects } from './projects'

export const partyRoles = pgTable(
  'party_roles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    label: text('label').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    tenantKey: unique('party_roles_tenant_key').on(table.id, table.organizationId),
    labelUnique: uniqueIndex('uniq_party_roles_label').on(table.organizationId, sql`lower(${table.label})`),
    labelLength: check('party_roles_label_length', sql`char_length(btrim(${table.label})) BETWEEN 1 AND 60`),
  })
)

export const projectParties = pgTable(
  'project_parties',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    name: text('name').notNull(),
    roleKey: text('role_key').$type<PartyRoleKey>(),
    roleId: uuid('role_id'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    projectFk: foreignKey({
      name: 'project_parties_project_fk',
      columns: [table.projectId, table.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete('cascade'),
    roleFk: foreignKey({
      name: 'project_parties_role_fk',
      columns: [table.roleId, table.organizationId],
      foreignColumns: [partyRoles.id, partyRoles.organizationId],
    }),
    tenantKey: unique('project_parties_tenant_key').on(table.id, table.organizationId),
    projectKey: unique('project_parties_project_key').on(table.id, table.projectId, table.organizationId),
    nameUnique: uniqueIndex('uniq_project_parties_name').on(table.organizationId, table.projectId, sql`lower(${table.name})`),
    nameLength: check('project_parties_name_length', sql`char_length(btrim(${table.name})) BETWEEN 1 AND 120`),
    roleKnown: check(
      'project_parties_role_known',
      sql`${table.roleKey} IS NULL OR ${table.roleKey} IN ('client', 'structural', 'checking_engineer', 'building_services', 'building_physics_fire', 'surveying', 'authority', 'contractor', 'internal')`
    ),
    oneRole: check('project_parties_one_role', sql`(${table.roleKey} IS NULL) <> (${table.roleId} IS NULL)`),
  })
)

export const projectPartyAddresses = pgTable(
  'project_party_addresses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: text('organization_id').notNull(),
    projectId: uuid('project_id').notNull(),
    partyId: uuid('party_id').notNull(),
    kind: text('kind').$type<PartyAddressKind>().notNull(),
    value: text('value').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    partyFk: foreignKey({
      name: 'project_party_addresses_party_fk',
      columns: [table.partyId, table.projectId, table.organizationId],
      foreignColumns: [projectParties.id, projectParties.projectId, projectParties.organizationId],
    }).onDelete('cascade'),
    valueUnique: uniqueIndex('uniq_project_party_addresses_value').on(table.organizationId, table.projectId, table.kind, table.value),
    partyIdx: index('idx_project_party_addresses_party').on(table.partyId),
    kindKnown: check('project_party_addresses_kind_known', sql`${table.kind} IN ('address', 'domain')`),
    valueLowered: check(
      'project_party_addresses_value_lowered',
      sql`${table.value} = lower(btrim(${table.value})) AND char_length(${table.value}) BETWEEN 3 AND 320`
    ),
  })
)

export type PartyRoleRow = typeof partyRoles.$inferSelect
export type ProjectPartyRow = typeof projectParties.$inferSelect
export type ProjectPartyAddressRow = typeof projectPartyAddresses.$inferSelect
