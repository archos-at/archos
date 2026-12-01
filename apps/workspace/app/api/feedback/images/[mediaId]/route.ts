import { apiRoute } from '@/lib/api/handler'
import { FEEDBACK_IMAGE_READ_LIMIT } from '@/lib/limits/catalog'
import { feedbackImageResponse } from '@/lib/product-feedback/service'

type Params = { mediaId?: string | string[] }

export const GET = apiRoute<Params>(
  async ({ params }) => feedbackImageResponse(typeof params.mediaId === 'string' ? params.mediaId : ''),
  {
    authz: {
      enforcedBy: 'any member: an unguessable PostHog media id, which PostHog itself serves to anyone holding it',
    },
    limits: { rule: FEEDBACK_IMAGE_READ_LIMIT },
  }
)
