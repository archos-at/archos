import { NotFoundError } from '@/lib/api/errors'
import { apiRoute, parseJsonBody, parseQuery } from '@/lib/api/handler'
import {
  deleteConversation,
  getConversation,
  updateConversationEngagement,
  updateConversationTitle,
} from '@/lib/conversations/service'
import { deleteConversationQuerySchema, updateConversationSchema } from '@/lib/conversations/conversation-wire'
import { setConversationTemporary } from '@/lib/conversations/temporary'

type Params = { id: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => getConversation(session, params.id),
  { authz: { enforcedBy: 'getConversation (requireResourceAccess)' } }
)

export const PATCH = apiRoute<Params>(
  async ({ session, params, request }) => {
    const body = await parseJsonBody(request, updateConversationSchema)
    let updated: Awaited<ReturnType<typeof setConversationTemporary>> | null = null
    if (body.temporary !== undefined) updated = await setConversationTemporary(session, params.id, body.temporary)
    if (body.title !== undefined) updated = await updateConversationTitle(session, params.id, body.title)
    if (body.engagement) updated = await updateConversationEngagement(session, params.id, body.engagement)
    return updated
  },
  {
    authz: {
      enforcedBy: 'updateConversationTitle / updateConversationEngagement / setConversationTemporary (requireResourceAccess)',
    },
  }
)

export const DELETE = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { onlyIfEmpty } = parseQuery(request, deleteConversationQuerySchema)
    try {
      await deleteConversation(session, params.id, { onlyIfEmpty: onlyIfEmpty === 'true' })
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error
    }
    return null
  },
  { authz: { enforcedBy: 'deleteConversation (requireResourceAccess)' } }
)
