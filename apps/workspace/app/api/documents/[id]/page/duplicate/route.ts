import { apiRoute } from '@/lib/api/handler'
import { duplicatePage } from '@/lib/pages/service'

type Params = { id: string }

export const POST = apiRoute<Params>(async ({ session, params, request }) => ({ page: await duplicatePage(session, params.id, request) }), {
  authz: {
    enforcedBy:
      'duplicatePage -> requirePage (getAccessibleDocument read) on the page, uploadToShelf (requireShelfWrite and folder write) where the copy goes; the in-product agent only from a chat, under its filing confinement',
  },
  status: 201,
})
