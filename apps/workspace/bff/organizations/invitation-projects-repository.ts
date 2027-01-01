import 'server-only'
import { and, eq } from 'drizzle-orm'
import { getDb } from '@/lib/db'
import { invitationProjects, type InvitationProjectRow } from '@/lib/db/schema/invitation-projects'

export type InvitedProject = Omit<InvitationProjectRow, 'createdAt'>

export async function listInvitedProjects(organizationId: string): Promise<InvitationProjectRow[]> {
  return getDb().select().from(invitationProjects).where(eq(invitationProjects.organizationId, organizationId))
}

export async function saveInvitedProject(row: InvitedProject): Promise<void> {
  await getDb()
    .insert(invitationProjects)
    .values(row)
    .onConflictDoUpdate({
      target: [invitationProjects.organizationId, invitationProjects.invitationId, invitationProjects.projectId],
      set: { roleSlug: row.roleSlug, invitedBy: row.invitedBy },
    })
}

export async function moveInvitedProjects(organizationId: string, fromInvitationId: string, toInvitationId: string): Promise<void> {
  await getDb()
    .update(invitationProjects)
    .set({ invitationId: toInvitationId })
    .where(and(eq(invitationProjects.organizationId, organizationId), eq(invitationProjects.invitationId, fromInvitationId)))
}

export async function deleteInvitedProjectsOf(organizationId: string, invitationId: string): Promise<void> {
  await getDb()
    .delete(invitationProjects)
    .where(and(eq(invitationProjects.organizationId, organizationId), eq(invitationProjects.invitationId, invitationId)))
}

export async function deleteInvitedProject({
  organizationId,
  invitationId,
  projectId,
}: Pick<InvitedProject, 'organizationId' | 'invitationId' | 'projectId'>): Promise<void> {
  await getDb()
    .delete(invitationProjects)
    .where(
      and(
        eq(invitationProjects.organizationId, organizationId),
        eq(invitationProjects.invitationId, invitationId),
        eq(invitationProjects.projectId, projectId)
      )
    )
}
