import { internalApiRoute, parseJsonBody } from '@/lib/api/handler'
import { requirePinnedSession, requireVerifiedContext } from '@/lib/api/internal-envelope'
import { withTenant } from '@/lib/db/tenant-context'
import { getAccessibleDocument } from '@/lib/documents/access'
import { findOpenVersion, findPublishedVersion } from '@/lib/documents/version-repository'
import { toDocumentVersionView } from '@/lib/documents/lifecycle'
import { internalDocumentVersionRequestSchema } from '@/lib/documents/lifecycle-types'

export const POST = internalApiRoute(
  'document-versions',
  async ({ request }) => {
    const context = requireVerifiedContext(request)
    const body = await parseJsonBody(request, internalDocumentVersionRequestSchema)
    const session = await requirePinnedSession(context)
    return withTenant({ organizationId: context.organizationId, userId: context.userId }, async () => {
      const document = await getAccessibleDocument(session, body.documentId)
      const current =
        (await findOpenVersion(document.id, session.organizationId)) ??
        (await findPublishedVersion(document.id, session.organizationId))
      return { documentId: document.id, version: current ? toDocumentVersionView(current) : null }
    })
  },
  {
    tenancy: {
      fromPayload:
        'the verified X-Request-Context envelope (organizationId), never the request body',
    },
    status: 201,
  },
)
