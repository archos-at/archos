import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { ForbiddenError } from '@/lib/api/errors'
import { actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { appFileDraftBodySchema } from '@/lib/conversations/conversation-wire'
import { fileConversationDraft } from '@/lib/conversations/draft-filing'
import { getLocale } from '@/i18n/server'

type Params = { id: string }

function actingHumanFlag(conversationId: string): false | undefined {
  if (!actingReaderIsAgent()) return undefined
  if (actingTurn()?.conversationId !== conversationId) {
    throw new ForbiddenError('The agent files only the drafts of the conversation it is answering in')
  }
  return false
}

export const POST = apiRoute<Params>(
  async ({ session, params, request }) => {
    const body = await parseJsonBody(request, appFileDraftBodySchema)
    return fileConversationDraft(
      session,
      params.id,
      {
        path: body.path,
        title: body.title,
        name: body.name,
        folderId: body.folderId,
        folder: body.folder,
        force: body.force,
        as: body.as,
        overChanges: body.overChanges,
        overNewer: body.overNewer,
        changeNote: body.changeNote,
        release: body.release === true,
        locale: await getLocale(),
        actingHuman: actingHumanFlag(params.id),
      },
      request,
    )
  },
  {
    authz: {
      enforcedBy:
        'fileConversationDraft (requireResourceAccess on the conversation, fileGeneratedDocument gates on the project and on write access to the chosen folder, refuses a folder of another project, and refuses an open destination for a thread that drew on a restricted folder); an agent call is bound to the conversation of its own turn',
    },
    status: 201,
  },
)
