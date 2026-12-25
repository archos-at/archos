import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { clearanceOf, readableFolderIdsFor } from '@/lib/authz/folder-access'
import { inPool } from '@/lib/utils/in-pool'
import { projectsWithRestricted, seekDecisions, type SoughtDecisions, type StandingDecision } from './repository'

const PROJECTS_AT_ONCE = 5

/** The caller has checked that this person opens these projects. */
export async function searchDecisionLog(
  session: AuthorizedSession,
  sought: Omit<SoughtDecisions, 'organizationId'>,
  page: { limit: number; offset: number }
): Promise<{ rows: (StandingDecision & { projectName: string })[]; total: number }> {
  const { organizationId, userId } = session
  const restricted = await projectsWithRestricted({ organizationId, projectIds: sought.projectIds })
  const readable = await inPool(restricted, PROJECTS_AT_ONCE, async (projectId) => readableFolderIdsFor(organizationId, projectId, await clearanceOf(session, projectId)))
  return seekDecisions({ ...sought, organizationId }, { userId, leads: false, readableFolderIds: readable.flatMap((ids) => [...ids]) }, page)
}
