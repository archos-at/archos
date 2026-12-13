import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { revertCorrection } from '@/lib/document-rooms/service'
import { revertCorrectionRequestSchema } from '@/lib/document-rooms/wire'

type Params = { id: string; roomId: string; correctionId: string }

export const POST = apiRoute<Params>(
  async ({ session, request, params }) =>
    revertCorrection(
      session,
      params.id,
      params.roomId,
      params.correctionId,
      await parseJsonBody(request, revertCorrectionRequestSchema)
    ),
  {
    authz: {
      enforcedBy: 'revertCorrection -> drawing-measure entitlement, getAccessibleDocument (project:documents:write)',
    },
  }
)
