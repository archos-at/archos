import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { resolveProjectDocumentsByName } from '@/lib/documents/document-listing'
import { toDocumentWireRows } from '@/lib/documents/list-projection'
import { byNameRequestSchema } from '@/lib/documents/by-name-types'
import { withNewestRevision } from '@/lib/documents/shown-revision-links'
import { shelfOf } from '@/lib/documents/shelf-scope'
import { resolveOfficeShelfDocumentsByName } from '@/lib/office-shelf/service'
import { resolvePersonalShelfDocumentsByName } from '@/lib/personal-shelf/service'

export const POST = apiRoute(
  async ({ session, request }) => {
    const { names, ...selector } = await parseJsonBody(request, byNameRequestSchema)
    const shelf = shelfOf(selector, request, session)
    const documents =
      shelf.kind === 'project'
        ? await resolveProjectDocumentsByName(session, shelf.projectId, names)
        : shelf.kind === 'personal'
          ? await resolvePersonalShelfDocumentsByName(session, names)
          : await resolveOfficeShelfDocumentsByName(session, names)
    return { documents: await toDocumentWireRows(session.organizationId, await withNewestRevision(session, shelf, documents)) }
  },
  {
    authz: {
      enforcedBy:
        'resolveProjectDocumentsByName (requireProjectAccess project:view) | resolveOfficeShelfDocumentsByName (any member, scoped to session.organizationId) | resolvePersonalShelfDocumentsByName (the caller’s own shelf only: shelfOf names session.userId)',
    },
  }
)
