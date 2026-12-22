import type { JSX } from 'react'
import { withPageSession } from '@/lib/auth/require-auth'
import { bestEffort } from '@/lib/best-effort'
import { getProjectStanding } from '@/lib/projects/project-standing'
import { getProjectStarters } from '@/lib/projects/project-starters'
import { ProjectStarters } from '@/features/cards/components/ProjectStarters'
import { ProjectStanding } from '@/features/projects/components/project-standing'

export async function ProjectStandingSlot({ projectId }: { projectId: string }): Promise<JSX.Element | null> {
  return withPageSession(async (session) => {
    const [first, standing] = await Promise.all([
      bestEffort('project starters', () => getProjectStarters(session, projectId)),
      bestEffort('project standing', () => getProjectStanding(session, projectId)),
    ])
    if (first && !standing?.yourPoints) return <ProjectStarters {...first} />
    return standing && <ProjectStanding standing={standing} />
  })
}
