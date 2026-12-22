import 'server-only'
import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ask, modelOf, personOf } from './ask'
import { requireCadProject } from './connection-service'
import { pictureOf } from './picture'
import type { CadModelRead, CadShowInput } from './wire'

const READ_MS = 45_000
const SHOW_MS = 20_000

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

export async function showInModel(
  session: AuthorizedSession,
  projectId: string,
  { projectKey, ...input }: CadShowInput & { projectKey?: string },
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  const { plan, ...shown } = await ask(owner, await modelOf(owner, projectId, projectKey), { kind: 'show', input, timeoutMs: SHOW_MS }, signal)
  const drawn = actingReaderIsAgent() ? null : pictureOf({ plan })
  return drawn ? { ...shown, plan: drawn.plan } : shown
}
