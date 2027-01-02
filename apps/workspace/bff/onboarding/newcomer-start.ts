import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { isProjectClosed } from '@/lib/projects/project-status'
import { listChatProjects, listProjects } from '@/lib/projects/service'
import { hasWrittenInOrganization } from './written-in-organization'

const PROJECTS_NAMED = 4

export interface NewcomerStart {
  projects: { id: string; name: string }[]
}

/** The way into their projects for a person who has written nothing yet; null for everybody else. */
export async function newcomerStartFor(session: AuthorizedSession): Promise<NewcomerStart | null> {
  if (await hasWrittenInOrganization(session.organizationId, session.userId)) return null
  const open = (await listProjects(session)).filter((project) => !isProjectClosed(project))
  if (open.length === 0) return null
  return {
    projects: open.slice(0, PROJECTS_NAMED).map(({ id, name }) => ({ id, name })),
  }
}

/** The newest open project a person who has written nothing yet can ask in; null for everybody else. */
export async function firstProjectOf(session: AuthorizedSession): Promise<string | null> {
  if (await hasWrittenInOrganization(session.organizationId, session.userId)) return null
  return (await listChatProjects(session)).find((project) => !isProjectClosed(project))?.id ?? null
}
