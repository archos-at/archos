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
import { CadOffer, OpenModelProvider } from '@/features/cad'
import { officeBesideModel } from '@/lib/cad/office'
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
    let canCollaborate = false
    try {
      canCollaborate = session ? isCollaborationEnabled(session) : false
    } catch {
      // Fail open: a session-lookup problem must not hide the chat.
    }
    const steps =
      session?.organizationId && session.organizationMembershipId
        ? await bestEffort('first steps', () => firstStepsFor(session as AuthorizedSession))
        : null
    const arrival = {
      resumes: await chatArrivalResumes(null, search),
      greetingName: session?.name ?? null,
      timeZone: session?.organizationId ? await officeTimeZone(session.organizationId) : undefined,
      standing: (
        <div className="flex flex-col items-center gap-4">
          {steps ? <FirstSteps {...steps} /> : <LookOfferOnArrival />}
          <CadOffer place="chat" />
        </div>
      ),
    }
    const office = await officeBesideModel()
    const chat = <PersonalChatClient canCollaborate={canCollaborate} arrival={arrival} />
    return office ? (
      <OpenModelProvider projectId={null} office={office}>
        {chat}
      </OpenModelProvider>
    ) : (
      chat
    )
  })

export default PersonalChatPage
