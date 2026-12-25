import { guestApiRoute } from '@/lib/api/guest-route'
import { parseQuery } from '@/lib/api/handler'
import { annotationPhotoQuerySchema } from '@/lib/annotation-photos/wire'
import { guestPhoto, removeGuestPhoto } from '@/lib/guest-review/guest-service'

type Params = { photoId: string }

export const GET = guestApiRoute<Params>(
  async ({ guest, request, params }) => guestPhoto(guest, params.photoId, parseQuery(request, annotationPhotoQuerySchema).size ?? 'full'),
  { authz: { enforcedBy: 'guestPhoto -> readableAnnotationPhoto -> guestSight: the photos of the items they see, and their own unsent ones' } }
)

export const DELETE = guestApiRoute<Params>(async ({ guest, params }) => removeGuestPhoto(guest, params.photoId), {
  authz: { enforcedBy: 'removeGuestPhoto -> removeGuestAnnotationPhoto: their own photos only, while the round is open' },
})
