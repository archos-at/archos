import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { startDocumentMoveRun } from '@/lib/projects/document-move-runs/service'
import { startDocumentMoveRunSchema } from '@/lib/projects/document-move-runs/types'

export const POST = apiRoute(
  async ({ session, request }) => startDocumentMoveRun(session, await parseJsonBody(request, startDocumentMoveRunSchema)),
  {
    status: 202,
    authz: {
      enforcedBy:
        'startDocumentMoveRun: only documents visible to the reader (documentVisibleTo) and living folders, all on one shelf; requireShelfWrite(shelf) ' +
        'up front; each item again in the job (moveDocumentToFolder, updateProjectFolder / updateOfficeShelfFolder / updatePersonalShelfFolder)',
    },
  }
)
