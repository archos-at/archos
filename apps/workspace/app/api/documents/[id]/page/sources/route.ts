import { apiRoute } from '@/lib/api/handler'
import { readCitedSources } from '@/lib/pages/cited-sources'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readCitedSources(session, params.id), {
  authz: {
    enforcedBy:
      'readCitedSources -> requirePage -> getAccessibleDocument (project:view | org membership | own shelf); each cited document only if the reader may open it, base knowledge only of the office’s entitled countries',
  },
})
