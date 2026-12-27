import { apiRoute } from '@/lib/api/handler'
import { FEEDBACK_IMAGE_READ_LIMIT } from '@/lib/limits/catalog'
import { teamImageResponse } from '@/lib/product-feedback/service'

type Params = { mediaId?: string | string[] }

export const GET = apiRoute<Params>(
  async ({ params }) => teamImageResponse(typeof params.mediaId === 'string' ? params.mediaId : ''),
  {
    authz: {
      enforcedBy: 'any member: an image the team put in a PostHog reply, which PostHog serves to anyone holding its id',
    },
    limits: { rule: FEEDBACK_IMAGE_READ_LIMIT },
  }
)
