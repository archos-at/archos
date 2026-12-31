import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isProjectClosed } from '@/lib/projects/project-status'
import { listProjects } from '@/lib/projects/service'
import { getUserPreferences } from '@/lib/user-preferences/service'
import { TOUR_SEEN_KEYS } from './product-tour'
import { hasWrittenInOrganization } from './written-in-organization'

const PROJECTS_NAMED = 4

export interface NewcomerStart {
  projects: { id: string; name: string }[]
  moreProjects: number
  offersTour: boolean
}

/** The way into their projects for a person who has written nothing yet; null for everybody else. */
export async function newcomerStartFor(session: AuthorizedSession): Promise<NewcomerStart | null> {
  if (await hasWrittenInOrganization(session.organizationId, session.userId)) return null
  const [projects, prefs] = await Promise.all([listProjects(session), getUserPreferences(session)])
  const open = projects.filter((project) => !isProjectClosed(project))
  if (open.length === 0) return null
  return {
    projects: open.slice(0, PROJECTS_NAMED).map(({ id, name }) => ({ id, name })),
    moreProjects: Math.max(0, open.length - PROJECTS_NAMED),
    offersTour: !prefs[TOUR_SEEN_KEYS.welcome],
  }
}
