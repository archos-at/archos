import { apiRoute, parseQuery } from '@/lib/api/handler'
import { listIssues } from '@/lib/annotations/project-marks'
import { issueListQuerySchema } from '@/lib/annotations/project-types'

export const GET = apiRoute(async ({ session, request }) => listIssues(session, parseQuery(request, issueListQuerySchema)), {
  authz: {
    enforcedBy:
      'listIssues -> reachFor: listProjects (project:view per project) or requireProjectAccess project:view, getProjectFolderAccess (hidden and restricted folders), shelfReaderFor (held uploads); canWriteDocument per document',
  },
})
