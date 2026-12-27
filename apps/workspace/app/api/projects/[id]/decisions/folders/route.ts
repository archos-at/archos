import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { readDecisionFolders, renameDecisionFolder } from '@/lib/project-decisions/folders'
import { renameDecisionFolderSchema } from '@/lib/project-decisions/wire'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readDecisionFolders(session, params.id), {
  authz: { enforcedBy: 'readDecisionFolders (requireProjectAccess project:view; other projects through listProjects)' },
})

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => renameDecisionFolder(session, params.id, await parseJsonBody(request, renameDecisionFolderSchema)),
  { authz: { enforcedBy: 'renameDecisionFolder (requireProjectAccess project:documents:write, project lead only)' } }
)
