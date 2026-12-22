import type { JSX } from 'react'
import { withPageSession } from '@/lib/auth/require-auth'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { bestEffort } from '@/lib/best-effort'
import { openModelsForTurn } from '@/lib/cad/connection-service'
import { getProjectStanding } from '@/lib/projects/project-standing'
import { getProjectStarters } from '@/lib/projects/project-starters'
import { OpenModelWatch } from '@/features/cad'
import { ModelStarters } from '@/features/cards/components/ModelStarters'
import { ProjectStarters } from '@/features/cards/components/ProjectStarters'
import { ProjectStanding } from '@/features/projects/components/project-standing'

export async function ProjectStandingSlot({ projectId }: { projectId: string }): Promise<JSX.Element | null> {
  return withPageSession(async (session) => (
    <>
      {isCadConnectorEnabled(session) && <OpenModelWatch />}
      {await standingOf(session, projectId)}
    </>
  ))
}

async function standingOf(session: AuthorizedSession, projectId: string): Promise<JSX.Element | null> {
  const [starters, standing, models] = await Promise.all([
    bestEffort('project starters', () => getProjectStarters(session, projectId)),
    bestEffort('project standing', () => getProjectStanding(session, projectId)),
    bestEffort('open CAD models', () => openModelsForTurn(session, projectId)),
  ])
  const linked = models?.filter((model) => model.linked) ?? []
  const [open] = linked
  if (open && linked.length === 1)
    return (
      <div className="flex flex-col gap-2">
        <ModelStarters model={{ name: open.name, selected: open.selected }} />
        {standing && <ProjectStanding standing={standing} />}
      </div>
    )
  if (starters && !standing?.yourPoints) return <ProjectStarters projectId={projectId} starters={starters} />
  return standing && <ProjectStanding standing={standing} />
}
