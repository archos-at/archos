import { apiRoute } from '@/lib/api/handler'
import { FEEDBACK_IMAGE_READ_LIMIT } from '@/lib/limits/catalog'
import { feedbackImageResponse } from '@/lib/product-feedback/service'

type Params = { mediaId?: string | string[] }

export const GET = apiRoute<Params>(
  async ({ session, params }) =>
    feedbackImageResponse(session, typeof params.mediaId === 'string' ? params.mediaId : ''),
  {
    authz: {
      enforcedBy:
        'feedbackImageResponse (the uploader; org:settings:manage for a sent image of the office; platform:settings:view for any sent image)',
    },
    limits: { rule: FEEDBACK_IMAGE_READ_LIMIT },
  }
)
