import { apiRoute, parseFormData, parseQuery } from '@/lib/api/handler'
import { BadRequestError } from '@/lib/api/errors'
import { DOCUMENT_UPLOAD_LIMIT } from '@/lib/limits'
import { readOlderRevisionChoice } from '@/lib/documents/older-revision'
import { listSheetRevisions, uploadNextRevision } from '@/lib/documents/sheet-revisions'
import { sheetRevisionsQuerySchema } from '@/lib/documents/sheet-revisions-wire'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, request, params }) => listSheetRevisions(session, params.id, parseQuery(request, sheetRevisionsQuerySchema)), {
  authz: { enforcedBy: 'listSheetRevisions -> getAccessibleDocument (read: project:view, the folder visible)' },
})

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => {
    const formData = await parseFormData(request)
    const file = formData.get('file')
    if (!(file instanceof File)) throw new BadRequestError('file is required')
    return uploadNextRevision(session, params.id, file, readOlderRevisionChoice(formData.get('olderRevision')) ?? 'warn', request)
  },
  {
    authz: {
      enforcedBy:
        'uploadNextRevision -> getAccessibleDocument (write: project:documents:write | project:edit, write on the folder) -> uploadDocument (requireProjectAccess project:documents:write)',
    },
    limits: { rule: DOCUMENT_UPLOAD_LIMIT },
    status: 201,
  }
)
