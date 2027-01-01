import 'server-only'
import { cookies } from 'next/headers'
import { LAST_PLACE_COOKIE } from '@/components/shell/landing'
import { bestEffort } from '@/lib/best-effort'
import { joinInvitedProjects } from '@/lib/onboarding/invited-projects'

/** Opens the projects of an accepted invitation and makes the first of them the place the person lands in. */
export async function landInInvitedProject(joiner: { organizationId: string; userId: string }): Promise<void> {
  await bestEffort('the projects of an accepted invitation', async () => {
    const [projectId] = await joinInvitedProjects(joiner)
    if (projectId) (await cookies()).set(LAST_PLACE_COOKIE, `/app/projects/${projectId}/chat`, { path: '/app', sameSite: 'lax' })
  })
}
