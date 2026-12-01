import { apiRoute } from '@/lib/api/handler'
import { feedbackImageResponse } from '@/lib/product-feedback/service'

type Params = { mediaId?: string | string[] }

export const GET = apiRoute<Params>(
  async ({ params }) => feedbackImageResponse(typeof params.mediaId === 'string' ? params.mediaId : ''),
  {
    authz: {
      enforcedBy: 'any member: an unguessable PostHog media id, which PostHog itself serves to anyone holding it',
    },
  }
)
