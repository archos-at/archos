import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ask, modelOf, personOf } from './ask'
import { requireCadProject } from './connection-service'
import type { CadModelRead } from './wire'

const READ_MS = 45_000

export async function readModel(
  session: AuthorizedSession,
  projectId: string,
  input: CadModelRead,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  await requireCadProject(session, projectId, 'project:view')
  const { view, projectKey, ...asked } = input
  const question = 'arguments' in asked ? { name: asked.name, params: asked.arguments, pageToken: asked.pageToken } : asked
  const owner = personOf(session)
  return ask(owner, await modelOf(owner, projectId, projectKey), { kind: view, input: question, timeoutMs: READ_MS }, signal)
}
