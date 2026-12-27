import { apiRoute } from '@/lib/api/handler'
import { listCopyTargets } from '@/lib/projects/document-copy-runs/targets'

export const GET = apiRoute(async ({ session }) => listCopyTargets(session), {
  authz: {
    enforcedBy:
      'listCopyTargets: the projects of the caller’s organization where they hold project:documents:write or project:edit ' +
      '(projectsHolding, closed projects left out), the office shelf for everything with canManageOfficeShelf and else for pages, and the caller’s own shelf ' +
      '(mayReachPersonalShelf); each copy run checks the target again (requireShelfWrite)',
  },
})
