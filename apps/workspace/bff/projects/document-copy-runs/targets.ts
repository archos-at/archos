import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { mayReachPersonalShelf } from '@/lib/documents/personal-shelf-door'
import { listProjectsInOrg } from '@/lib/projects/repository'
import { projectsHolding } from '@/lib/projects/service'
import type { CopyTargetList } from './types'

export async function listCopyTargets(session: AuthorizedSession): Promise<CopyTargetList> {
  const projects = await projectsHolding(
    session,
    await listProjectsInOrg(session.organizationId, { order: 'newest' }),
    DOCUMENT_WRITE_PERMISSIONS
  )
  return {
    targets: [
      ...projects.map((project) => ({ scope: 'project' as const, projectId: project.id, name: project.name })),
      { scope: 'office_shelf' as const, takes: canManageOfficeShelf(session) ? ('everything' as const) : ('pages' as const) },
      ...(mayReachPersonalShelf(session) ? [{ scope: 'personal' as const }] : []),
    ],
  }
}
