import { apiRoute, parseQuery } from '@/lib/api/handler'
import { renderWikiPage } from '@/lib/pages/page-rendition'
import { pageRenditionQuerySchema } from '@/lib/pages/page-wire'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => renderWikiPage(session, params.id, parseQuery(request, pageRenditionQuerySchema).versionId),
  {
    authz: {
      enforcedBy:
        'renderWikiPage -> readWikiPage | readVersionContent -> getAccessibleDocument (project:view | org membership | own shelf); each picture, linked page and open point only if the reader may open it',
    },
  }
)
