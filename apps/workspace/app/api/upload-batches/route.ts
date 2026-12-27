import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { openUploadBatchSchema } from '@/lib/upload-batches/batch-wire'
import { listArrivingUploads, openUploadBatch } from '@/lib/upload-batches/service'

export const GET = apiRoute(async ({ session }) => listArrivingUploads(session), {
  authz: { enforcedBy: 'listArrivingUploads -> listOwnOpenBatches (the uploader only, within the organization), requireProjectAccess project:view' },
})

export const POST = apiRoute(
  async ({ session, request }) => {
    const input = await parseJsonBody(request, openUploadBatchSchema)
    await openUploadBatch(session, input)
    return { id: input.id }
  },
  {
    authz: {
      enforcedBy:
        'openUploadBatch (project: requireProjectAccess project:documents:write; Bürobibliothek: canManageOfficeShelf; chat: each upload is authorized on its own and the batch grants nothing)',
    },
  }
)
