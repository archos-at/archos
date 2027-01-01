import { type ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getUserSession } from '@/lib/auth/session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffort } from '@/lib/best-effort'
import { newcomerStartFor } from '@/lib/onboarding/newcomer-start'
import { firstStepsFor } from '@/lib/onboarding/first-steps'
import { NewcomerStart } from '@/features/onboarding/components/newcomer-start'
import { FirstSteps } from '@/features/onboarding/components/first-steps'
import { SheetDrawing } from '@/components/brand/sheet-drawing'
import { LookOfferOnArrival } from '@/features/chat/look-offers'
import { isCollaborationEnabled } from '@/lib/authz/feature-flags'
import { chatRouteElsewhere } from '@/lib/conversations/chat-route'
import { chatArrivalResumes } from '@/lib/conversations/chat-arrival'
import { runWithTenantSlot } from '@/lib/db/tenant-context'
import { CadOffer, OpenModelProvider } from '@/features/cad'
import { StartOffer } from '@/features/file-server'
import { officeBesideModel } from '@/lib/cad/office'
import { nextFileServerStep } from '@/lib/file-server/start-offer'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { PersonalChatClient } from './personal-chat-client'

interface PersonalChatPageProps {
  searchParams: Promise<{ session?: string; new?: string }>
}

const FIRST_STEP_DRAWINGS = {
  project: <SheetDrawing kind="project" />,
  documents: <SheetDrawing kind="documents" turn={1} />,
  question: <SheetDrawing kind="question" turn={2} />,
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
    const newcomer =
      !steps && session?.organizationId && session.organizationMembershipId
        ? await bestEffort('newcomer start', () => newcomerStartFor(session as AuthorizedSession))
        : null
    const serverStep =
      session?.organizationId && session.organizationMembershipId
        ? await bestEffort('next step with the file server', () => nextFileServerStep(session as AuthorizedSession))
        : null
    const lookOffer = steps || newcomer ? null : <LookOfferOnArrival />
    const arrival = {
      resumes: await chatArrivalResumes(null, search),
      greetingName: session?.name ?? null,
      officeTimeZone: session?.organizationId ? await officeTimeZone(session.organizationId) : undefined,
      standing: (
        <div className="flex flex-col items-center gap-4">
          {steps && <FirstSteps {...steps} drawings={FIRST_STEP_DRAWINGS} />}
          {newcomer && (
            <NewcomerStart
              {...newcomer}
              drawings={newcomer.projects.map(({ id }, index) => (
                <SheetDrawing key={id} kind="project" turn={index} />
              ))}
            />
          )}
          {serverStep ? <StartOffer next={serverStep}>{lookOffer}</StartOffer> : lookOffer}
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
