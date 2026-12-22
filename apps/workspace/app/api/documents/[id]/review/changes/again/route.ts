import { apiRoute } from '@/lib/api/handler'
import { compareAgain } from '@/lib/drawing-reviews/changes-service'

type Params = { id: string }

export const POST = apiRoute<Params>(async ({ session, params }) => compareAgain(session, params.id), {
  authz: { enforcedBy: 'compareAgain -> requireWritableDocument (write)' },
  status: 202,
})
