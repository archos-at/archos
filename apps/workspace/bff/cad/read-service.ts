import 'server-only'
import type { output } from 'zod'
import type { AuthorizedSession } from '@/lib/auth/types'
import { getChange } from './change-service'
import { getProjectCad } from './connection-service'
import { getWork } from './export-service'
import { readModel } from './model-service'
import { getShown } from './show-service'
import { listModelStates, listSharedModels } from './states/state-views'
import type { cadReadInputSchema } from './wire'

export function readCad(
  session: AuthorizedSession,
  projectId: string,
  input: output<typeof cadReadInputSchema>,
  signal: AbortSignal
): Promise<unknown> {
  switch (input.view) {
    case 'status':
      return getProjectCad(session, projectId)
    case 'models':
      return listSharedModels(session, projectId)
    case 'states':
      return listModelStates(session, projectId, input.modelId)
    case 'change':
      return getChange(session, projectId, input.changeId)
    case 'shown':
      return getShown(session, projectId, input.answerId)
    case 'work':
      return getWork(session, projectId, input.callId)
    default:
      return readModel(session, projectId, input, signal)
  }
}
