import 'server-only'
import { getLocale } from '@/i18n/server'
import { BadRequestError, ConflictError, ForbiddenError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { listOrganizationRoles } from '@/lib/authz/custom-roles'
import { hasPermission, ORG_PERMISSIONS } from '@/lib/authz/permissions'
import { getWorkOS } from '@/lib/workos/client'
import type { InvitationList, InvitationRefusal, InviteInput, OrganizationInvitation } from './invitation-wire'
import { getOrgSettings } from './service'

type WorkosInvitation = Awaited<ReturnType<ReturnType<typeof getWorkOS>['userManagement']['getInvitation']>>

const toInvitation = (invitation: WorkosInvitation): OrganizationInvitation => ({
  id: invitation.id,
  email: invitation.email,
  roleSlug: invitation.roleSlug,
  expiresAt: new Date(invitation.expiresAt).toISOString(),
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
  const [invitations, roles] = await Promise.all([
    pendingInvitations(session.organizationId),
    listOrganizationRoles(session),
  ])
  return {
    invitations: invitations.map(toInvitation),
    roles: roles.filter((role) => within(session, role.permissions)).map(({ slug, name }) => ({ slug, name })),
  }
}

export async function inviteToOrganization(
  session: AuthorizedSession,
  { email, roleSlug, locale }: InviteInput,
  request: Request
): Promise<OrganizationInvitation> {
  requireMemberManager(session)
  const { organizationId, userId } = session
  const role = (await listOrganizationRoles(session)).find((candidate) => candidate.slug === roleSlug)
  if (!role) throw new BadRequestError('This office has no such role.', refusal('unknown-role'))
  if (!within(session, role.permissions)) {
    throw new ForbiddenError('You can only give a role whose permissions you hold yourself.', refusal('role-exceeds-own'))
  }

  const { userManagement } = getWorkOS()
  const [known, pending, settings] = await Promise.all([
    userManagement.listUsers({ organizationId, email }),
    pendingInvitations(organizationId, email),
    getOrgSettings(organizationId),
  ])
  if (known.data.length > 0) throw new ConflictError('This person is already in the office.', refusal('already-member'))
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
  return toInvitation(sent)
}
