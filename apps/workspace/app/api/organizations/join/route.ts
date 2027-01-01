import { refreshSession } from '@workos-inc/authkit-nextjs'
import { z } from 'zod'
import { captureServer } from '@/lib/analytics/posthog-server'
import { UnauthorizedError } from '@/lib/api/errors'
import { parseJsonBody, publicApiRoute } from '@/lib/api/handler'
import { recordAuditEvent } from '@/lib/audit/service'
import { landInInvitedProject } from '@/lib/onboarding/land-in-invited-project'
import { acceptOpenInvitation } from '@/lib/onboarding/open-invitations'

const joinSchema = z.object({ invitationId: z.string().min(1).max(100) }).strict()

async function signedInPerson(): Promise<{ id: string; email: string }> {
  const session = await refreshSession({ ensureSignedIn: true }).catch(() => null)
  if (!session?.user) throw new UnauthorizedError()
  return session.user
}

/** False when the office asks for a sign-in of its own, such as SSO; the membership stands either way. */
async function enterOffice(organizationId: string): Promise<boolean> {
  try {
    await refreshSession({ organizationId, ensureSignedIn: true })
    return true
  } catch (error) {
    console.warn(`[join] the session could not move to ${organizationId}:`, error)
    return false
  }
}

export const POST = publicApiRoute(
  async ({ request }) => {
    const { invitationId } = await parseJsonBody(request, joinSchema)
    const user = await signedInPerson()
    const { organizationId, roleSlug } = await acceptOpenInvitation(user.id, invitationId)

    await recordAuditEvent({
      organizationId,
      actor: { userId: user.id, email: user.email },
      action: 'org.invitation.accepted',
      targetType: 'organization',
      targetId: organizationId,
      metadata: { invitationId, role: roleSlug },
      request,
    })
    captureServer({ event: 'invitation_accepted_in_app', distinctId: user.id, organizationId })
    await landInInvitedProject({ organizationId, userId: user.id })
    return { entered: await enterOffice(organizationId) }
  },
  {
    why: 'a person invited to an office has none yet, so requireAuthorizedSession would reject exactly the callers this endpoint exists for; it authenticates via refreshSession({ ensureSignedIn: true }) and takes only an open invitation to their own verified address',
  }
)
