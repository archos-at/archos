import { getLocale } from '@/i18n/server'
import { actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { refuseLicensedFileForAgent } from '@/lib/base-knowledge/door-guard'
import { replaceVersionContent, toDocumentVersionView, type ReplaceVersionOptions } from '@/lib/documents/lifecycle'
import { readVersionContent } from '@/lib/documents/version-content'
import { replaceContentRequestSchema } from '@/lib/documents/lifecycle-types'

type Params = { id: string; versionId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }) => {
    await refuseLicensedFileForAgent(session, params.id)
    return new Response(await readVersionContent(session, params.id, params.versionId), {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'inline',
      },
    })
  },
  {
    authz: {
      enforcedBy:
        'readVersionContent -> getAccessibleDocument (project:view | org membership | conversation viewer)',
    },
  }
)

async function agentTurnWrite(): Promise<Partial<ReplaceVersionOptions>> {
  if (!actingReaderIsAgent()) return {}
  const turn = actingTurn()
  if (!turn) return { actingHuman: false }
  return {
    actingHuman: false,
    agentOwnOnly: true,
    origin: { conversationId: turn.conversationId, locale: await getLocale() },
  }
}

export const PUT = apiRoute<Params>(
  async ({ session, params, request }) => {
    const { content, ifMatch } = await parseJsonBody(request, replaceContentRequestSchema)
    const version = await replaceVersionContent(session, params.id, params.versionId, content, ifMatch, {
      request,
      ...(await agentTurnWrite()),
    })
    return { version: await toDocumentVersionView(session.organizationId, version) }
  },
  {
    authz: {
      enforcedBy:
        'replaceVersionContent -> getAccessibleDocument + requireProjectAccess (project:documents:write | project:edit, AND project:documents:generate); the agent in a conversation only on a draft it made in that conversation',
    },
  }
)
