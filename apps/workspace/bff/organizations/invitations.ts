import 'server-only'
import { getLocale } from '@/i18n/server'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import { bestEffort } from '@/lib/best-effort'
import type { AuthorizedSession } from '@/lib/auth/types'
import { listOrganizationRoles } from '@/lib/authz/custom-roles'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { inboundMailDomain } from '@/lib/inbound-mail/address'
import { isOnMailDomain, mailDomainOf } from '@/lib/inbound-mail/mail-domain'
import { MEMBER_MANAGERS, requireMayGiveProjectRole } from '@/lib/projects/members-service'
import { listProjectNamesInOrg } from '@/lib/projects/repository'
import { listProjects, projectsHolding } from '@/lib/projects/service'
import { getWorkOS } from '@/lib/workos/client'
import { deleteInvitedProjectsOf, listInvitedProjects, moveInvitedProjects, saveInvitedProject } from './invitation-projects-repository'
import { DEFAULT_INVITATION_ROLE, isExpiredForGood, type InvitationList, type InvitationRefusal, type InviteInput, type OrganizationInvitation } from './invitation-wire'
import { getOrgSettings } from './service'

type WorkosInvitation = Awaited<ReturnType<ReturnType<typeof getWorkOS>['userManagement']['getInvitation']>>

const toInvitation = (invitation: WorkosInvitation, projects: OrganizationInvitation['projects']): OrganizationInvitation => ({
  id: invitation.id,
  email: invitation.email,
  roleSlug: invitation.roleSlug,
  expiresAt: new Date(invitation.expiresAt).toISOString(),
  expired: invitation.state === 'expired',
  projects,
})

function requireMemberManager(session: AuthorizedSession): void {
  if (!hasPermission(session, ORG_PERMISSIONS.membersManage)) throw new ForbiddenError()
}

const refusal = (reason: InvitationRefusal) => ({ reason })

const within = (session: AuthorizedSession, permissions: readonly string[] = []): boolean =>
  permissions.every((permission) => session.permissions.includes(permission))

async function invitationsOf(organizationId: string, email?: string): Promise<WorkosInvitation[]> {
  const page = await getWorkOS().userManagement.listInvitations({ organizationId, ...(email ? { email } : {}) })
  return page.autoPagination()
}

const isPending = (invitation: WorkosInvitation): boolean => invitation.state === 'pending'

/** The open ones, then the newest expired one of each address that has neither joined nor an open one. */
function waitingInvitations(invitations: readonly WorkosInvitation[]): WorkosInvitation[] {
  const pending = invitations.filter(isPending)
  const settled = new Set(invitations.filter(({ state }) => state === 'pending' || state === 'accepted').map(({ email }) => email.toLowerCase()))
  const expired = new Map<string, WorkosInvitation>()
  for (const invitation of invitations) {
    const email = invitation.email.toLowerCase()
    if (invitation.state !== 'expired' || settled.has(email) || isExpiredForGood(invitation)) continue
    const newest = expired.get(email)
    if (!newest || new Date(newest.expiresAt) < new Date(invitation.expiresAt)) expired.set(email, invitation)
  }
  return [...pending, ...expired.values()]
}

export async function listInvitations(session: AuthorizedSession): Promise<InvitationList> {
  requireMemberManager(session)
  const [invitations, roles, visible, waiting] = await Promise.all([
    invitationsOf(session.organizationId),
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
    invitations: waitingInvitations(invitations).map((invitation) => toInvitation(invitation, opening(invitation.id))),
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

async function requireMayGiveRole(session: AuthorizedSession, roleSlug: string): Promise<void> {
  const role = (await listOrganizationRoles(session)).find((candidate) => candidate.slug === roleSlug)
  if (!role) throw new BadRequestError('This office has no such role.', refusal('unknown-role'))
  if (!within(session, role.permissions)) {
    throw new ForbiddenError('You can only give a role whose permissions you hold yourself.', refusal('role-exceeds-own'))
  }
}

const mailLocale = async (organizationId: string) => (await getOrgSettings(organizationId)).defaultLocale ?? (await getLocale())

type InvitationAuditAction = 'org.invitation.sent' | 'org.invitation.resent' | 'org.invitation.withdrawn'

async function recordInvitation(
  { organizationId, userId, email }: AuthorizedSession,
  action: InvitationAuditAction,
  invitation: WorkosInvitation,
  request: Request
): Promise<void> {
  await recordAuditEvent({
    organizationId,
    actor: { userId, email },
    action,
    targetType: 'organization',
    targetId: organizationId,
    metadata: { invitationId: invitation.id, role: invitation.roleSlug ?? DEFAULT_INVITATION_ROLE },
    request,
  })
}

function refuseAddressReadByAProject(email: string): void {
  const domain = inboundMailDomain()
  if (domain && isOnMailDomain(mailDomainOf(email.toLowerCase()), domain)) {
    throw new BadRequestError('This is the address of a project, not of a person.', refusal('project-address'))
  }
}

async function sendMail(
  session: AuthorizedSession,
  { email, roleSlug, locale }: Pick<InviteInput, 'email' | 'locale'> & { roleSlug: string },
  request: Request
): Promise<WorkosInvitation> {
  const { organizationId, userId } = session
  const sent = await getWorkOS().userManagement.sendInvitation({
    email,
    organizationId,
    inviterUserId: userId,
    roleSlug,
    locale: locale ?? (await mailLocale(organizationId)),
  })
  await recordInvitation(session, 'org.invitation.sent', sent, request)
  return sent
}

/** With a project, an invitation that is already open gains it; no second mail goes out. */
export async function inviteToOrganization(
  session: AuthorizedSession,
  { email, roleSlug: chosenRole, locale, project }: InviteInput,
  request: Request
): Promise<OrganizationInvitation> {
  requireMemberManager(session)
  refuseAddressReadByAProject(email)
  const { organizationId } = session
  const roleSlug = chosenRole ?? DEFAULT_INVITATION_ROLE
  await requireMayGiveRole(session, roleSlug)

  if (project) await requireMayGiveProjectRole(session, project.id, project.roleSlug)

  const { userManagement } = getWorkOS()
  const [known, pending] = await Promise.all([
    userManagement.listUsers({ organizationId, email }),
    invitationsOf(organizationId, email).then((all) => all.filter(isPending)),
  ])
  if (known.data.length > 0) throw new ConflictError('This person is already in the office.', refusal('already-member'))
  if (pending[0] && project && chosenRole && pending[0].roleSlug !== chosenRole) {
    throw new ConflictError('This person is already invited with another role in the office.', refusal('invited-with-another-role'))
  }
  if (pending[0] && project) return openOnJoining(session, pending[0], project, request)
  if (pending.length > 0) throw new ConflictError('This person already has an open invitation.', refusal('already-invited'))

  const sent = await sendMail(session, { email, roleSlug, locale }, request)
  const opened = project && (await bestEffort('the project of an invitation', () => openOnJoining(session, sent, project, request)))
  return opened || toInvitation(sent, [])
}

const isMissing = (error: unknown): boolean => (error as { status?: unknown } | null)?.status === 404

async function invitationOfOffice(session: AuthorizedSession, invitationId: string): Promise<WorkosInvitation> {
  const invitation = await getWorkOS()
    .userManagement.getInvitation(invitationId)
    .catch((error: unknown) => {
      if (isMissing(error)) throw new NotFoundError()
      throw error
    })
  if (invitation.organizationId !== session.organizationId) throw new NotFoundError()
  return invitation
}

const noLongerOpen = () => new ConflictError('This invitation is no longer open.', refusal('no-longer-open'))

async function replaceExpired(session: AuthorizedSession, expired: WorkosInvitation, request: Request): Promise<WorkosInvitation> {
  const { organizationId } = session
  const { email } = expired
  const roleSlug = expired.roleSlug ?? DEFAULT_INVITATION_ROLE
  await requireMayGiveRole(session, roleSlug)
  const [known, others] = await Promise.all([
    getWorkOS().userManagement.listUsers({ organizationId, email }),
    invitationsOf(organizationId, email),
  ])
  if (known.data.length > 0) throw new ConflictError('This person is already in the office.', refusal('already-member'))
  if (others.some(isPending)) throw new ConflictError('This person already has an open invitation.', refusal('already-invited'))
  const sent = await sendMail(session, { email, roleSlug }, request)
  await bestEffort('the projects of an expired invitation', () => moveInvitedProjects(organizationId, expired.id, sent.id))
  return sent
}

/** An open invitation goes out once more; an expired one is replaced by a new one with the same role and projects. */
export async function resendInvitation(session: AuthorizedSession, invitationId: string, request: Request): Promise<{ id: string }> {
  requireMemberManager(session)
  const invitation = await invitationOfOffice(session, invitationId)
  refuseAddressReadByAProject(invitation.email)
  if (invitation.state === 'expired') return { id: (await replaceExpired(session, invitation, request)).id }
  if (!isPending(invitation)) throw noLongerOpen()
  await getWorkOS().userManagement.resendInvitation(invitationId, { locale: await mailLocale(session.organizationId) })
  await recordInvitation(session, 'org.invitation.resent', invitation, request)
  return { id: invitationId }
}

export async function withdrawInvitation(session: AuthorizedSession, invitationId: string, request: Request): Promise<{ id: string }> {
  requireMemberManager(session)
  const invitation = await invitationOfOffice(session, invitationId)
  if (!isPending(invitation)) throw noLongerOpen()
  await getWorkOS().userManagement.revokeInvitation(invitationId)
  await recordInvitation(session, 'org.invitation.withdrawn', invitation, request)
  await bestEffort('the projects of a withdrawn invitation', () => deleteInvitedProjectsOf(session.organizationId, invitationId))
  return { id: invitationId }
}
