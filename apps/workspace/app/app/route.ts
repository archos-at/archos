import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { UnauthorizedError } from '@/lib/api/errors'
import { withPageSession } from '@/lib/auth/require-auth'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { bestEffort } from '@/lib/best-effort'
import { firstProjectOf } from '@/lib/onboarding/newcomer-start'
import { findProjectInOrg } from '@/lib/projects/repository'
import { FIRST_PLACE, LAST_PLACE_COOKIE, landingPath } from '@/components/shell/landing'
import { projectIdFromPathname } from '@/components/shell/org-sections'

/** Null for somebody whose session ended; a person without an office is still sent to name one. */
function asPerson<T>(read: (session: AuthorizedSession) => Promise<T>): Promise<T | null> {
  return withPageSession(read).catch((error: unknown) => {
    if (error instanceof UnauthorizedError) return null
    throw error
  })
}

export async function GET(): Promise<never> {
  const lastPlace = (await cookies()).get(LAST_PLACE_COOKIE)?.value
  if (!lastPlace) {
    const first = await asPerson((session) => bestEffort('the first project of a newcomer', () => firstProjectOf(session)))
    redirect(first ? landingPath(`/app/projects/${first}/chat`) : FIRST_PLACE)
  }
  const target = landingPath(lastPlace)
  const projectId = projectIdFromPathname(target)
  if (projectId === null) redirect(target)
  const reachable = await asPerson(async (session) => {
    try {
      await requireProjectAccess(session, projectId, 'project:view')
      return (await findProjectInOrg(projectId, session.organizationId)) !== null
    } catch {
      return false
    }
  })
  redirect(reachable ? target : FIRST_PLACE)
}
