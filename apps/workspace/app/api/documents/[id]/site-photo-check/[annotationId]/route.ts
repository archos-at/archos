import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { roomPeerOf } from '@/lib/annotations/peer-header'
import { decideSitePhotoProposal } from '@/lib/annotations/site-photo'
import { sitePhotoDecisionRequestSchema } from '@/lib/annotations/site-photo-wire'

type Params = { id: string; annotationId: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) => {
    const { decision } = await parseJsonBody(request, sitePhotoDecisionRequestSchema)
    return decideSitePhotoProposal(session, params.id, params.annotationId, decision, {
      kind: 'person',
      peerId: roomPeerOf(request),
    })
  },
  {
    authz: {
      enforcedBy:
        'decideSitePhotoProposal -> getAccessibleDocument (read) on the photo, the link under documentVisibleTo and the hidden folders, then updateAnnotation / requireWritableDocument (write) on the mark’s document',
    },
  }
)
