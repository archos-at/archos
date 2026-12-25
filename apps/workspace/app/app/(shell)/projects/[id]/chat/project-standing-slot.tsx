import type { JSX } from 'react'
import { withPageSession } from '@/lib/auth/require-auth'
import { bestEffort } from '@/lib/best-effort'
import { getProjectStanding } from '@/lib/projects/project-standing'
import { getProjectStarters } from '@/lib/projects/project-starters'
import { ProjectStarters } from '@/features/cards/components/ProjectStarters'
import { ProjectStanding } from '@/features/projects/components/project-standing'

export async function ProjectStandingSlot({ projectId }: { projectId: string }): Promise<JSX.Element | null> {
  return withPageSession(async (session) => {
    const [starters, standing] = await Promise.all([
      bestEffort('project starters', () => getProjectStarters(session, projectId)),
      bestEffort('project standing', () => getProjectStanding(session, projectId)),
    ])
    if (starters && !standing?.yourPoints) return <ProjectStarters projectId={projectId} starters={starters} />
    return standing && <ProjectStanding standing={standing} />
  })
}
