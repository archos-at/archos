import 'server-only'
import { getLocale } from '@/i18n/server'
import { BadRequestError, ConflictError, ForbiddenError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import { bestEffort } from '@/lib/best-effort'
import type { AuthorizedSession } from '@/lib/auth/types'
import { listOrganizationRoles } from '@/lib/authz/custom-roles'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { MEMBER_MANAGERS, requireMayGiveProjectRole } from '@/lib/projects/members-service'
import { listProjectNamesInOrg } from '@/lib/projects/repository'
import { listProjects, projectsHolding } from '@/lib/projects/service'
import { getWorkOS } from '@/lib/workos/client'
import { listInvitedProjects, saveInvitedProject } from './invitation-projects-repository'
import { DEFAULT_INVITATION_ROLE, type InvitationList, type InvitationRefusal, type InviteInput, type OrganizationInvitation } from './invitation-wire'
import { getOrgSettings } from './service'

type WorkosInvitation = Awaited<ReturnType<ReturnType<typeof getWorkOS>['userManagement']['getInvitation']>>

const toInvitation = (invitation: WorkosInvitation, projects: OrganizationInvitation['projects']): OrganizationInvitation => ({
  id: invitation.id,
  email: invitation.email,
  roleSlug: invitation.roleSlug,
  expiresAt: new Date(invitation.expiresAt).toISOString(),
  projects,
})

function requireMemberManager(session: AuthorizedSession): void {
  if (!hasPermission(session, ORG_PERMISSIONS.membersManage)) throw new ForbiddenError()
}

const refusal = (reason: InvitationRefusal) => ({ reason })

const within = (session: AuthorizedSession, permissions: readonly string[] = []): boolean =>
  permissions.every((permission) => session.permissions.includes(permission))

async function pendingInvitations(organizationId: string, email?: string): Promise<WorkosInvitation[]> {
  const page = await getWorkOS().userManagement.listInvitations({ organizationId, ...(email ? { email } : {}) })
  return (await page.autoPagination()).filter((invitation) => invitation.state === 'pending')
}

export async function listInvitations(session: AuthorizedSession): Promise<InvitationList> {
  requireMemberManager(session)
  const [invitations, roles, visible, waiting] = await Promise.all([
    pendingInvitations(session.organizationId),
    listOrganizationRoles(session),
    listProjects(session),
    listInvitedProjects(session.organizationId),
  ])
  const nameOf = new Map(visible.map(({ id, name }) => [id, name]))
  const opening = (invitationId: string) =>
    waiting.flatMap((row) => {
      const name = row.invitationId === invitationId ? nameOf.get(row.projectId) : undefined
      return name === undefined ? [] : [{ id: row.projectId, name, roleSlug: row.roleSlug }]
    })
  return {
    invitations: invitations.map((invitation) => toInvitation(invitation, opening(invitation.id))),
    projects: (await projectsHolding(session, visible, MEMBER_MANAGERS)).map(({ id, name }) => ({ id, name })),
    roles: roles.filter((role) => within(session, role.permissions)).map(({ slug, name }) => ({ slug, name })),
  }
}

type ProjectChoice = NonNullable<InviteInput['project']>

async function openOnJoining(
  session: AuthorizedSession,
  invitation: WorkosInvitation,
  project: ProjectChoice,
  request: Request
): Promise<OrganizationInvitation> {
  const { organizationId, userId } = session
  const { id: projectId, roleSlug } = project
  const name = (await listProjectNamesInOrg(organizationId, [projectId])).get(projectId) ?? ''
  await saveInvitedProject({ organizationId, invitationId: invitation.id, projectId, roleSlug, invitedBy: userId })
  await recordAuditEvent({
    organizationId,
    actor: { userId, email: session.email },
    action: 'project.invitation.added',
    targetType: 'project',
    targetId: projectId,
    metadata: { invitationId: invitation.id, roleSlug },
    request,
  })
  return toInvitation(invitation, [{ id: projectId, name, roleSlug }])
}

/** With a project, an invitation that is already open gains it; no second mail goes out. */
export async function inviteToOrganization(
  session: AuthorizedSession,
  { email, roleSlug: chosenRole, locale, project }: InviteInput,
  request: Request
): Promise<OrganizationInvitation> {
  requireMemberManager(session)
  const { organizationId, userId } = session
  const roleSlug = chosenRole ?? DEFAULT_INVITATION_ROLE
  const role = (await listOrganizationRoles(session)).find((candidate) => candidate.slug === roleSlug)
  if (!role) throw new BadRequestError('This office has no such role.', refusal('unknown-role'))
  if (!within(session, role.permissions)) {
    throw new ForbiddenError('You can only give a role whose permissions you hold yourself.', refusal('role-exceeds-own'))
  }

  if (project) await requireMayGiveProjectRole(session, project.id, project.roleSlug)

  const { userManagement } = getWorkOS()
  const [known, pending, settings] = await Promise.all([
    userManagement.listUsers({ organizationId, email }),
    pendingInvitations(organizationId, email),
    getOrgSettings(organizationId),
  ])
  if (known.data.length > 0) throw new ConflictError('This person is already in the office.', refusal('already-member'))
  if (pending[0] && project && chosenRole && pending[0].roleSlug !== chosenRole) {
    throw new ConflictError('This person is already invited with another role in the office.', refusal('invited-with-another-role'))
  }
  if (pending[0] && project) return openOnJoining(session, pending[0], project, request)
  if (pending.length > 0) throw new ConflictError('This person already has an open invitation.', refusal('already-invited'))

  const sent = await userManagement.sendInvitation({
    email,
    organizationId,
    inviterUserId: userId,
    roleSlug,
    locale: locale ?? settings.defaultLocale ?? (await getLocale()),
  })
  await recordAuditEvent({
    organizationId,
    actor: { userId, email: session.email },
    action: 'org.invitation.sent',
    targetType: 'organization',
    targetId: organizationId,
    metadata: { invitationId: sent.id, role: roleSlug },
    request,
  })
  const opened = project && (await bestEffort('the project of an invitation', () => openOnJoining(session, sent, project, request)))
  return opened || toInvitation(sent, [])
}
