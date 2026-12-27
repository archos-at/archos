import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { revisionLinkSchema } from '@/lib/documents/document-wire'
import { setRevisionLink } from '@/lib/documents/revision-service'

type Params = { id: string }

export const PUT = apiRoute<Params>(
  async ({ session, request, params }) => {
    const { older, linked, reopen } = await parseJsonBody(request, revisionLinkSchema)
    return setRevisionLink(session, params.id, older, linked, request, 'details', reopen)
  },
  {
    authz: {
      enforcedBy:
        'setRevisionLink -> getAccessibleDocument x2 (project:documents:write / project:edit, write on the folder; org:office_shelf:manage for the Bürobibliothek)',
    },
  }
)
