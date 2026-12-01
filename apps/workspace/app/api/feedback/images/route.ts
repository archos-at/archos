import { apiRoute, parseFormData } from '@/lib/api/handler'
import { FEEDBACK_IMAGE_LIMIT } from '@/lib/limits/catalog'
import { uploadFeedbackImage } from '@/lib/product-feedback/service'

export const POST = apiRoute(
  async ({ request }) => uploadFeedbackImage((await parseFormData(request)).get('image')),
  {
    authz: { enforcedBy: 'any member: the image goes to the platform PostHog project, bounded by FEEDBACK_IMAGE_LIMIT' },
    limits: { rule: FEEDBACK_IMAGE_LIMIT },
    status: 201,
  }
)
