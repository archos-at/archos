import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { DOCUMENT_UPLOAD_LIMIT } from '@/lib/limits'
import { mintUploadLink } from '@/lib/documents/upload-links'
import { uploadLinkRequestSchema } from '@/lib/documents/upload-link-wire'

export const POST = apiRoute(
  async ({ session, request }) => mintUploadLink(session, request, await parseJsonBody(request, uploadLinkRequestSchema)),
  {
    authz: {
      sessionOnly: true,
      why:
        'the link stores bytes only under the caller’s own upload home (session.userId) and files nothing; ' +
        'document-upload with stagedFileId files them through the shelf write, folder access, screening and quota checks of any upload',
    },
    limits: { rule: DOCUMENT_UPLOAD_LIMIT },
  }
)
