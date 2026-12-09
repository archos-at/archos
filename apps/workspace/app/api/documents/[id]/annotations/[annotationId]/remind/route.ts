import { apiRoute } from '@/lib/api/handler'
import { remindHolder } from '@/lib/drawing-reviews/service'

type Params = { id: string; annotationId: string }

export const POST = apiRoute<Params>(async ({ session, params }) => remindHolder(session, params.id, params.annotationId), {
  authz: { enforcedBy: 'remindHolder -> getAccessibleDocument (project:documents:write)' },
})
