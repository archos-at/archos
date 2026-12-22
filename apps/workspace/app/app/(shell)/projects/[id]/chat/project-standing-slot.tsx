import type { JSX } from 'react'
import { withPageSession } from '@/lib/auth/require-auth'
import { bestEffort } from '@/lib/best-effort'
import { getFirstFindings } from '@/lib/projects/first-findings'
import { getProjectStanding } from '@/lib/projects/project-standing'
import { ProjectStarters } from '@/features/cards/components/ProjectStarters'
import { FirstFindings } from '@/features/projects/components/first-findings'
import { ProjectStanding } from '@/features/projects/components/project-standing'

export async function ProjectStandingSlot({ projectId }: { projectId: string }): Promise<JSX.Element | null> {
  return withPageSession(async (session) => {
    const [findings, standing] = await Promise.all([
      bestEffort('first findings', () => getFirstFindings(session, projectId)),
      bestEffort('project standing', () => getProjectStanding(session, projectId)),
    ])
    if (findings && !standing?.points.length) {
      return <FirstFindings findings={findings} starters={<ProjectStarters starters={findings.starters} />} />
    }
    return standing && <ProjectStanding standing={standing} />
  })
}
