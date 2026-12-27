import { apiRoute, parseFormData } from '@/lib/api/handler'
import { BadRequestError } from '@/lib/api/errors'
import { DOCUMENT_UPLOAD_LIMIT } from '@/lib/limits'
import { toDocumentVersionView } from '@/lib/documents/lifecycle'
import { replaceDraftFile } from '@/lib/documents/replace-draft-file'

type Params = { id: string; versionId: string }

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const formData = await parseFormData(request)
    const file = formData.get('file')
    const ifMatch = formData.get('ifMatch')
    if (!(file instanceof File)) throw new BadRequestError('file is required')
    if (typeof ifMatch !== 'string' || ifMatch.trim() === '') throw new BadRequestError('ifMatch is required')
    const version = await replaceDraftFile(session, params.id, params.versionId, file, ifMatch.trim(), request)
    return { version: await toDocumentVersionView(session.organizationId, version) }
  },
  {
    authz: { enforcedBy: 'replaceDraftFile -> replaceVersionFile(replace_file) -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit); an agent writes as draftWriter says, the in-product agent only into a draft it made in its chat' },
    limits: { rule: DOCUMENT_UPLOAD_LIMIT },
  }
)
