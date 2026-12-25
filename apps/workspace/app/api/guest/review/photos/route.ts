import { guestApiRoute } from '@/lib/api/guest-route'
import { parsePhotoForm } from '@/lib/annotation-photos/photo-form'
import { addGuestPhoto } from '@/lib/guest-review/guest-service'
import { ANNOTATION_PHOTO_LIMIT } from '@/lib/limits/catalog'

export const POST = guestApiRoute(async ({ guest, request }) => addGuestPhoto(guest, await parsePhotoForm(request)), {
  authz: { enforcedBy: 'addGuestPhoto -> addGuestAnnotationPhoto: a guest of the open round, on the one document their link names' },
  limit: ANNOTATION_PHOTO_LIMIT,
  status: 201,
})
