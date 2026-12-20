import { apiRoute } from '@/lib/api/handler'
import { readRevisionChanges } from '@/lib/drawing-reviews/changes-service'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readRevisionChanges(session, params.id), {
  authz: { enforcedBy: 'readRevisionChanges -> getAccessibleDocument (read)' },
})
