import { apiRoute, parseQuery } from '@/lib/api/handler'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { annotationPhotoResponse, removeAnnotationPhoto } from '@/lib/annotation-photos/service'
import { annotationPhotoQuerySchema } from '@/lib/annotation-photos/wire'

type Params = { id: string; photoId: string }

export const GET = apiRoute<Params>(
  async ({ session, request, params }) =>
    annotationPhotoResponse(session, params.id, params.photoId, parseQuery(request, annotationPhotoQuerySchema).size ?? 'full'),
  {
    authz: {
      enforcedBy:
        'annotationPhotoResponse -> getAccessibleDocument (read), then readableAnnotationPhoto (who sees the annotation; a draft only its adder)',
    },
  }
)

export const DELETE = apiRoute<Params>(
  async ({ session, request, params }) =>
    removeAnnotationPhoto(session, params.id, params.photoId, { kind: 'person', peerId: roomPeerOf(request) }),
  {
    authz: { enforcedBy: 'removeAnnotationPhoto -> requireWritableDocument (project:documents:write), own photos only' },
  }
)
