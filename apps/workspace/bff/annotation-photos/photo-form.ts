import 'server-only'
import { boundedRequest } from '@/lib/api/bounded-request'
import { PayloadTooLargeError } from '@/lib/api/errors'
import { parseFormData } from '@/lib/api/handler'
import { MAX_ANNOTATION_PHOTO_BYTES, MAX_ANNOTATION_THUMBNAIL_BYTES } from './wire'

const UPLOAD_BODY_MAX = MAX_ANNOTATION_PHOTO_BYTES + MAX_ANNOTATION_THUMBNAIL_BYTES + 64 * 1024

export async function parsePhotoForm(request: Request): Promise<FormData> {
  if (Number(request.headers.get('content-length') ?? 0) > UPLOAD_BODY_MAX) throw new PayloadTooLargeError(UPLOAD_BODY_MAX)
  return parseFormData(boundedRequest(request, UPLOAD_BODY_MAX))
}
