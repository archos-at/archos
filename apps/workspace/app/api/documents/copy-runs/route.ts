import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { startDocumentCopyRun } from '@/lib/projects/document-copy-runs/service'
import { startDocumentCopyRunSchema } from '@/lib/projects/document-copy-runs/types'

export const POST = apiRoute(
  async ({ session, request }) => startDocumentCopyRun(session, await parseJsonBody(request, startDocumentCopyRunSchema)),
  {
    status: 202,
    authz: {
      enforcedBy:
        'startDocumentCopyRun: only documents visible to the reader (documentVisibleTo) and folders they may read, all on one shelf; ' +
        'requireShelfWrite(shelf) up front; each folder again in the job (the shelf folder create: folder write) and each file ' +
        '(getAccessibleDocument to read it, the shelf upload to write the copy: folder write, IFC guard)',
    },
  }
)
