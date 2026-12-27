import { apiRoute } from '@/lib/api/handler'
import { parsePhotoForm } from '@/lib/annotation-photos/photo-form'
import { addAnnotationPhoto } from '@/lib/annotation-photos/service'
import { ANNOTATION_PHOTO_LIMIT } from '@/lib/limits/catalog'

type Params = { id: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => addAnnotationPhoto(session, params.id, await parsePhotoForm(request)),
  {
    authz: { enforcedBy: 'addAnnotationPhoto -> requireWritableDocument -> getAccessibleDocument (project:documents:write)' },
    limits: { rule: ANNOTATION_PHOTO_LIMIT },
    status: 201,
  }
)
