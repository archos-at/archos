import { apiRoute, parseQuery } from '@/lib/api/handler'
import { filingPlaceFor } from '@/lib/file-server/service'
import { filingPlaceQuery } from '@/lib/file-server/wire'

export const GET = apiRoute<{ id: string }>(async ({ session, params, request }) => filingPlaceFor(session, params.id, parseQuery(request, filingPlaceQuery).folder), {
  authz: { enforcedBy: 'filingPlaceFor (file-server flag + project:view for the linked folders; requireFolderWrite: project:documents:write; listProjectFolders shows only what the person sees)' },
})
