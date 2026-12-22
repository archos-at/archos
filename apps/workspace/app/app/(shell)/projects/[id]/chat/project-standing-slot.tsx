import type { JSX } from 'react'
import { withPageSession } from '@/lib/auth/require-auth'
import type { AuthorizedSession } from '@/lib/auth/types'
import { bestEffort } from '@/lib/best-effort'
import { listAccessibleModels } from '@/lib/bim/model-service'
import { canOfferSetup } from '@/lib/cad/offer'
import { CadOffer } from '@/features/cad'
import { getProjectStanding } from '@/lib/projects/project-standing'
import { getProjectStarters } from '@/lib/projects/project-starters'
import { ModelStart } from '@/features/cards/components/ModelStarters'
import { ProjectStarters } from '@/features/cards/components/ProjectStarters'
import { ProjectStanding } from '@/features/projects/components/project-standing'

export async function ProjectStandingSlot({ projectId }: { projectId: string }): Promise<JSX.Element | null> {
  return withPageSession(async (session) => {
    const [standing, hasModel] = await Promise.all([
      standingOf(session, projectId),
      canOfferSetup(session) ? bestEffort('a model in the project', () => holdsModel(session, projectId)) : null,
    ])
    return (
      <ModelStart>
        {standing}
        {hasModel && <CadOffer place="chat" />}
      </ModelStart>
    )
  })
}

const holdsModel = async (session: AuthorizedSession, projectId: string): Promise<boolean> =>
  (await listAccessibleModels(session, projectId, { limit: 1 })).length > 0

async function standingOf(session: AuthorizedSession, projectId: string): Promise<JSX.Element | null> {
  const [starters, standing] = await Promise.all([
    bestEffort('project starters', () => getProjectStarters(session, projectId)),
    bestEffort('project standing', () => getProjectStanding(session, projectId)),
  ])
  if (starters && !standing?.yourPoints) return <ProjectStarters projectId={projectId} starters={starters} />
  return standing && <ProjectStanding standing={standing} />
}
