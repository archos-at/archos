import type { JSX } from 'react'
import { connection } from 'next/server'
import { getUserSession } from '@/lib/auth/session'
import { bestEffort } from '@/lib/best-effort'
import { runWithTenantSlot } from '@/lib/db/tenant-context'
import { openInvitationsOf } from '@/lib/onboarding/open-invitations'
import { selfServeDisabled } from '@/lib/organizations/self-serve'
import { OrganizationOnboarding } from './organization-onboarding'

export default async function OrganizationOnboardingPage(): Promise<JSX.Element> {
  await connection()
  const invitations = await runWithTenantSlot(async () => {
    const session = await getUserSession()
    return session && bestEffort('the open invitations of a person without an office', () => openInvitationsOf(session.userId))
  })
  return <OrganizationOnboarding selfServeDisabled={selfServeDisabled()} invitations={invitations ?? []} />
}
