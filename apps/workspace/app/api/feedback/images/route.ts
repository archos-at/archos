import { PayloadTooLargeError } from '@/lib/api/errors'
import { apiRoute, parseFormData } from '@/lib/api/handler'
import { FEEDBACK_IMAGE_LIMIT } from '@/lib/limits/catalog'
import { boundedRequest, uploadFeedbackImage } from '@/lib/product-feedback/service'
import { PRODUCT_FEEDBACK_IMAGE_BYTES_MAX } from '@/lib/product-feedback/types'

const UPLOAD_BODY_MAX = PRODUCT_FEEDBACK_IMAGE_BYTES_MAX + 64 * 1024

export const POST = apiRoute(
  async ({ session, request }) => {
    if (Number(request.headers.get('content-length') ?? 0) > UPLOAD_BODY_MAX) {
      throw new PayloadTooLargeError(UPLOAD_BODY_MAX)
    }
    const form = await parseFormData(boundedRequest(request, UPLOAD_BODY_MAX))
    return uploadFeedbackImage(session, form.get('image'))
  },
  {
    authz: { enforcedBy: 'uploadFeedbackImage (any member; the image is stored in their organization, keyed to session.userId)' },
    limits: { rule: FEEDBACK_IMAGE_LIMIT },
    status: 201,
  }
)
