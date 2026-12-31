import { Suspense, type JSX } from 'react'
import { withPageSession } from '@/lib/auth/require-auth'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { bestEffort } from '@/lib/best-effort'
import { listSharedModels } from '@/lib/cad/states/state-views'
import { newestFiled } from '@/lib/cad/states/state-wire'
import { CadOffer } from '@/features/cad'
import { getBriefedServer, getProjectBriefing, needsBriefing } from '@/lib/projects/project-briefing'
import { getProjectStanding } from '@/lib/projects/project-standing'
import { getProjectStarters } from '@/lib/projects/project-starters'
import { ModelStart } from '@/features/cards/components/ModelStarters'
import { ProjectStarters } from '@/features/cards/components/ProjectStarters'
import { BriefedServerRow, ProjectBriefing } from '@/features/project-briefing/components/project-briefing'
import { ProjectStanding } from '@/features/projects/components/project-standing'

export async function ProjectStandingSlot({ projectId }: { projectId: string }): Promise<JSX.Element | null> {
  return withPageSession(async (session) => {
    const [standing, briefing, filed] = await Promise.all([
      standingOf(session, projectId),
      bestEffort('project briefing', async () => ((await needsBriefing(session, projectId)) ? getProjectBriefing(session, projectId) : null)),
      isCadConnectorEnabled(session) ? bestEffort('filed model', () => listSharedModels(session, projectId)) : null,
    ])
    return (
      <div className="arrives flex flex-col gap-4">
        {briefing && (
          <ProjectBriefing briefing={briefing}>
            <Suspense fallback={null}>
              <OnServer projectId={projectId} />
            </Suspense>
          </ProjectBriefing>
        )}
        <ModelStart projectId={projectId} filed={newestFiled(filed ?? [])}>
          {standing}
          <CadOffer place="chat" />
        </ModelStart>
      </div>
    )
  })
}

async function OnServer({ projectId }: { projectId: string }): Promise<JSX.Element | null> {
  return withPageSession(async (session) => <BriefedServerRow server={await bestEffort('newest files on the server', () => getBriefedServer(session, projectId))} />)
}

async function standingOf(session: AuthorizedSession, projectId: string): Promise<JSX.Element | null> {
  const [starters, standing] = await Promise.all([
    bestEffort('project starters', () => getProjectStarters(session, projectId)),
    bestEffort('project standing', () => getProjectStanding(session, projectId)),
  ])
  if (starters && !standing?.yourPoints) return <ProjectStarters projectId={projectId} starters={starters} />
  return standing && <ProjectStanding standing={standing} />
}
