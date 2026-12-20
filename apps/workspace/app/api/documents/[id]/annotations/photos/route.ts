import { boundedRequest } from '@/lib/api/bounded-request'
import { PayloadTooLargeError } from '@/lib/api/errors'
import { apiRoute, parseFormData } from '@/lib/api/handler'
import { addAnnotationPhoto } from '@/lib/annotation-photos/service'
import { MAX_ANNOTATION_PHOTO_BYTES, MAX_ANNOTATION_THUMBNAIL_BYTES } from '@/lib/annotation-photos/wire'
import { ANNOTATION_PHOTO_LIMIT } from '@/lib/limits/catalog'

const UPLOAD_BODY_MAX = MAX_ANNOTATION_PHOTO_BYTES + MAX_ANNOTATION_THUMBNAIL_BYTES + 64 * 1024

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => {
    if (Number(request.headers.get('content-length') ?? 0) > UPLOAD_BODY_MAX) throw new PayloadTooLargeError(UPLOAD_BODY_MAX)
    return addAnnotationPhoto(session, params.id, await parseFormData(boundedRequest(request, UPLOAD_BODY_MAX)))
  },
  {
    authz: { enforcedBy: 'addAnnotationPhoto -> requireWritableDocument -> getAccessibleDocument (project:documents:write)' },
    limits: { rule: ANNOTATION_PHOTO_LIMIT },
    status: 201,
  }
)
