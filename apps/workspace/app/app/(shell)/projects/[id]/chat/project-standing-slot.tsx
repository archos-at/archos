import type { JSX } from 'react'
import { withPageSession } from '@/lib/auth/require-auth'
import { bestEffort } from '@/lib/best-effort'
import { getProjectStanding } from '@/lib/projects/project-standing'
import { ProjectStanding } from '@/features/projects/components/project-standing'

export async function ProjectStandingSlot({ projectId }: { projectId: string }): Promise<JSX.Element | null> {
  return withPageSession(async (session) => {
    const standing = await bestEffort('project standing', () => getProjectStanding(session, projectId))
    return standing && <ProjectStanding standing={standing} />
  })
}
