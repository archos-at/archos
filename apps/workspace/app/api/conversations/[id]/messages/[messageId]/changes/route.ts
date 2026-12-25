import { apiRoute } from '@/lib/api/handler'
import { listTurnChanges } from '@/lib/changes/service'
import type { TurnChangesResponse } from '@/lib/changes/types'

type Params = { id: string; messageId: string }

export const GET = apiRoute<Params>(
  async ({ session, params }): Promise<TurnChangesResponse> => {
    return { changes: await listTurnChanges(session, params.id, params.messageId) }
  },
  {
    authz: {
      enforcedBy:
        "listTurnChanges (requireResourceAccess viewer on the conversation + each change's document through listAnnotations' read gate)",
    },
  }
)
