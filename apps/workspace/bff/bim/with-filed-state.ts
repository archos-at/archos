import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { filedStates, type Read } from './filed-state'
import { modelListReader } from './model-service'
import type { FiledState } from './types'

/** Adds to models the state each one is of. */
export async function withFiledState<Model extends Read>(
  session: AuthorizedSession,
  projectId: string,
  models: readonly Model[]
): Promise<(Model & { filed: FiledState | null })[]> {
  const states = await filedStates(session.organizationId, await modelListReader(session, projectId), models)
  return models.map((model) => ({ ...model, filed: states.get(model.documentId) ?? null }))
}
