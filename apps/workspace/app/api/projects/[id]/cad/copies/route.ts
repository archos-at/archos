import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { cadCopiesDeleteSchema } from '@/lib/cad/link-wire'
import { deleteModelCopies } from '@/lib/cad/states/model-copies'

export const DELETE = apiRoute<{ id: string }>(
  async ({ session, params, request }) => {
    const { modelId } = await parseJsonBody(request, cadCopiesDeleteSchema)
    await deleteModelCopies(session, params.id, modelId, request)
  },
  { authz: { enforcedBy: 'deleteModelCopies (cad-connector flag + project:documents:write, legal holds)' } }
)
