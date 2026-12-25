import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { documentBinTerms, startDocumentBinRun } from '@/lib/projects/document-bin-runs/service'
import { startDocumentBinRunSchema } from '@/lib/projects/document-bin-runs/types'

export const GET = apiRoute(async () => documentBinTerms(), {
  authz: { sessionOnly: true, why: 'the date a delete made now stays restorable until; it reads no document' },
})

export const POST = apiRoute(
  async ({ session, request }) => startDocumentBinRun(session, await parseJsonBody(request, startDocumentBinRunSchema)),
  {
    status: 202,
    authz: {
      enforcedBy:
        'startDocumentBinRun: only documents visible to the reader (documentVisibleTo), all on one shelf; binPolicyOf(shelf).assertMayDelete ' +
        '(project:documents:write | org:office_shelf:manage, or any member for pages alone) or the owner of the personal shelf; each document again in the job (moveDocumentToBin)',
    },
  }
)
