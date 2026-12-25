import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { can } from '@/lib/authz/decide'

export async function visibleProjectId(session: AuthorizedSession, projectId: string | undefined): Promise<string | null> {
  return projectId && (await can(session, 'project:view', { type: 'project', id: projectId })) ? projectId : null
}
