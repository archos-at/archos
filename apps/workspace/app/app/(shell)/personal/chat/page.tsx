import { type ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getUserSession } from '@/lib/auth/session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffort } from '@/lib/best-effort'
import { firstStepsFor } from '@/lib/onboarding/first-steps'
import { FirstSteps } from '@/features/onboarding/components/first-steps'
import { LookOfferOnArrival } from '@/features/chat/look-offers'
import { isCollaborationEnabled } from '@/lib/authz/feature-flags'
import { chatRouteElsewhere } from '@/lib/conversations/chat-route'
import { chatArrivalResumes } from '@/lib/conversations/chat-arrival'
import { runWithTenantSlot } from '@/lib/db/tenant-context'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { PersonalChatClient } from './personal-chat-client'

interface PersonalChatPageProps {
  searchParams: Promise<{ session?: string; new?: string }>
}

const PersonalChatPage = async ({ searchParams }: PersonalChatPageProps): Promise<ReactNode> =>
  runWithTenantSlot(async () => {
    const session = await getUserSession().catch(() => null)
    const search = await searchParams
    const conversationId = search.session
    if (conversationId && session?.organizationId && session.organizationMembershipId) {
      const elsewhere = await chatRouteElsewhere(session as AuthorizedSession, conversationId, null)
      if (elsewhere) redirect(elsewhere)
    }
    const canCollaborate = session ? isCollaborationEnabled(session) : false
    const steps =
      session?.organizationId && session.organizationMembershipId
        ? await bestEffort('first steps', () => firstStepsFor(session as AuthorizedSession))
        : null
    const arrival = {
      resumes: await chatArrivalResumes(null, search),
      greetingName: session?.name ?? null,
      officeTimeZone: session?.organizationId ? await officeTimeZone(session.organizationId) : undefined,
      standing: steps ? <FirstSteps {...steps} /> : <LookOfferOnArrival />,
    }
    return <PersonalChatClient canCollaborate={canCollaborate} arrival={arrival} />
  })

export default PersonalChatPage
