import type { JSX } from 'react'
import { withPageSession } from '@/lib/auth/require-auth'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { bestEffort } from '@/lib/best-effort'
import { listSharedModels } from '@/lib/cad/states/state-views'
import { newestFiled } from '@/lib/cad/states/state-wire'
import { CadOffer } from '@/features/cad'
import { getProjectBriefing, needsBriefing } from '@/lib/projects/project-briefing'
import { getProjectStanding } from '@/lib/projects/project-standing'
import { getProjectStarters } from '@/lib/projects/project-starters'
import { ModelStart } from '@/features/cards/components/ModelStarters'
import { ProjectStarters } from '@/features/cards/components/ProjectStarters'
import { ProjectBriefing } from '@/features/project-briefing/components/project-briefing'
import { ProjectStanding } from '@/features/projects/components/project-standing'

/** A phone has room above its composer for the questions or the files they are about, not for both. */
const ROOM_FOR_THE_QUESTIONS = 'mt-2 max-md:hidden'

export async function ProjectStandingSlot({ projectId }: { projectId: string }): Promise<JSX.Element | null> {
  return withPageSession(async (session) => {
    const [{ asks, first, all, points }, briefing, filed] = await Promise.all([
      standingOf(session, projectId),
      bestEffort('project briefing', async () => ((await needsBriefing(session, projectId)) ? getProjectBriefing(session, projectId) : null)),
      isCadConnectorEnabled(session) ? bestEffort('filed model', () => listSharedModels(session, projectId)) : null,
    ])
    return (
      <div className="arrives flex flex-col gap-4 pt-0.5">
        {briefing && first}
        {briefing && (
          <div className={asks ? ROOM_FOR_THE_QUESTIONS : undefined}>
            <ProjectBriefing briefing={briefing} />
          </div>
        )}
        <ModelStart projectId={projectId} filed={newestFiled(filed ?? [])}>
          {briefing ? points : (first ?? all)}
          <CadOffer place="chat" />
        </ModelStart>
      </div>
    )
  })
}

interface ProjectStart {
  /** Whether `first` holds questions, and not only word that documents are being read. */
  asks: boolean
  /** What to ask the project's documents, for a person who has not written here; what waits for them goes first. */
  first: JSX.Element | null
  all: JSX.Element | null
  /** Beside the newest files only what waits for the reader is said: one list of news is enough. */
  points: JSX.Element | null
}

async function standingOf(session: AuthorizedSession, projectId: string): Promise<ProjectStart> {
  const [starters, standing] = await Promise.all([
    bestEffort('project starters', () => getProjectStarters(session, projectId)),
    bestEffort('project standing', () => getProjectStanding(session, projectId)),
  ])
  const offered = standing?.yourPoints ? null : starters
  return {
    asks: !!offered && offered.length > 0,
    first: offered && <ProjectStarters projectId={projectId} starters={offered} />,
    all: standing && <ProjectStanding standing={standing} />,
    points: standing && <ProjectStanding standing={{ ...standing, newDocuments: [] }} />,
  }
}
