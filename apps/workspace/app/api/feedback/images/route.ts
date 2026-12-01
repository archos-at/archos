import { apiRoute, parseFormData } from '@/lib/api/handler'
import { FEEDBACK_IMAGE_LIMIT } from '@/lib/limits/catalog'
import { uploadFeedbackImage } from '@/lib/product-feedback/service'

export const POST = apiRoute(
  async ({ session, request }) => uploadFeedbackImage(session, (await parseFormData(request)).get('image')),
  {
    authz: { enforcedBy: 'uploadFeedbackImage (any member; the image is stored in their organization, keyed to session.userId)' },
    limits: { rule: FEEDBACK_IMAGE_LIMIT },
    status: 201,
  }
)
