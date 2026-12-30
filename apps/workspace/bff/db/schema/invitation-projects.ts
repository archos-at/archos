import { sql } from 'drizzle-orm'
import { check, foreignKey, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core'
import type { ProjectMemberRoleSlug } from '@/lib/projects/participants-client'
import { projects } from './projects'

/** A project an open invitation to the office opens, waiting for the person to join. */
export const invitationProjects = pgTable(
  'invitation_projects',
  {
    organizationId: text('organization_id').notNull(),
    invitationId: text('invitation_id').notNull(),
    projectId: uuid('project_id').notNull(),
    roleSlug: text('role_slug').$type<ProjectMemberRoleSlug>().notNull(),
    invitedBy: text('invited_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    pk: primaryKey({ name: 'invitation_projects_pk', columns: [table.organizationId, table.invitationId, table.projectId] }),
    projectFk: foreignKey({
      name: 'invitation_projects_project_fk',
      columns: [table.projectId, table.organizationId],
      foreignColumns: [projects.id, projects.organizationId],
    }).onDelete('cascade'),
    roleKnown: check(
      'invitation_projects_role_known',
      sql`${table.roleSlug} IN ('project-viewer', 'project-contributor', 'project-editor', 'project-admin')`
    ),
    projectIdx: index('idx_invitation_projects_project').on(table.projectId, table.organizationId),
  })
)
export type InvitationProjectRow = typeof invitationProjects.$inferSelect
