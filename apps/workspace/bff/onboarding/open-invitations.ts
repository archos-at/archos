import 'server-only'
import { ConflictError, NotFoundError } from '@/lib/api/errors'
import { bestEffort } from '@/lib/best-effort'
import { DEFAULT_INVITATION_ROLE } from '@/lib/organizations/invitation-wire'
import { getWorkOS } from '@/lib/workos/client'

type WorkosInvitation = Awaited<ReturnType<ReturnType<typeof getWorkOS>['userManagement']['getInvitation']>>
type OfficeInvitation = WorkosInvitation & { organizationId: string }

export interface OpenInvitationToOffice {
  id: string
  officeName: string
  email: string
}

/** Read from WorkOS, never from the session: an address counts only while it is the person's and verified. */
async function verifiedAddressOf(userId: string): Promise<string | null> {
  const { email, emailVerified } = await getWorkOS().userManagement.getUser(userId)
  return emailVerified ? email.toLowerCase() : null
}

const isForAddress = (invitation: WorkosInvitation, address: string): invitation is OfficeInvitation =>
  invitation.organizationId !== null && invitation.email.toLowerCase() === address

const isOpen = ({ state, expiresAt }: WorkosInvitation): boolean => state === 'pending' && new Date(expiresAt).getTime() > Date.now()

/** The offices that wait for this person, for somebody who signed in without the link of the mail. */
export async function openInvitationsOf(userId: string): Promise<OpenInvitationToOffice[]> {
  const address = await verifiedAddressOf(userId)
  if (!address) return []
  const { userManagement, organizations } = getWorkOS()
  const sent = await userManagement.listInvitations({ email: address }).then((page) => page.autoPagination())
  const open = sent.filter((invitation) => isForAddress(invitation, address)).filter(isOpen)
  const named = await Promise.all(
    open.map(({ id, email, organizationId }) =>
      bestEffort('the name of an office that invited', async () => ({ id, email, officeName: (await organizations.getOrganization(organizationId)).name }))
    )
  )
  return named.filter((invitation) => invitation !== null)
}

const isMissing = (error: unknown): boolean => (error as { status?: unknown } | null)?.status === 404

/** Takes an invitation addressed to this person; one they have taken already answers the same office again. */
export async function acceptOpenInvitation(userId: string, invitationId: string): Promise<{ organizationId: string; roleSlug: string }> {
  const { userManagement } = getWorkOS()
  const [address, invitation] = await Promise.all([
    verifiedAddressOf(userId),
    userManagement.getInvitation(invitationId).catch((error: unknown) => {
      if (isMissing(error)) throw new NotFoundError()
      throw error
    }),
  ])
  if (!address || !isForAddress(invitation, address)) throw new NotFoundError()
  const { organizationId } = invitation
  const roleSlug = invitation.roleSlug ?? DEFAULT_INVITATION_ROLE
  if (invitation.state === 'accepted' && invitation.acceptedUserId === userId) return { organizationId, roleSlug }
  if (!isOpen(invitation)) throw new ConflictError('This invitation is no longer open.', { reason: 'no-longer-open' })
  await userManagement.acceptInvitation(invitationId)
  return { organizationId, roleSlug }
}
