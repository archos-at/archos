import { apiRoute, parseQuery } from '@/lib/api/handler'
import { draftPreviewQuerySchema } from '@/lib/conversations/conversation-wire'
import { refuseUnframedView } from '@/lib/html-views/respond'
import { viewConversationDraft } from '@/lib/conversations/draft-file'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params, request }) => {
    refuseUnframedView(request)
    const { path } = parseQuery(request, draftPreviewQuerySchema)
    return viewConversationDraft(session, params.id, path)
  },
  { authz: { enforcedBy: 'viewConversationDraft (requireResourceAccess viewer on the conversation)' } },
)
