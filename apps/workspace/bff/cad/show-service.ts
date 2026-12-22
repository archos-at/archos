import 'server-only'
import { actingTurn } from '@/lib/agent-api/acting-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { NotFoundError } from '@/lib/api/errors'
import { ask, modelOf, personOf } from './ask'
import { requireCadProject } from './connection-service'
import { listLiveModels } from './device-repository'
import { tellPerson } from './live'
import { findShowing, replaceShowing } from './showing-repository'
import type { CadShowRequest, CadShownView } from './wire'

const SHOW_MS = 20_000

/** What the agent shows during a turn stays with its answer, which can end it or show it again. */
export async function showInModel(
  session: AuthorizedSession,
  projectId: string,
  { projectKey, again, ...asked }: CadShowRequest,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  const earlier = again ? await findShowing(owner, projectId, again) : null
  if (again && !earlier) throw new NotFoundError('That answer showed nothing in the model, or it is too long ago.')
  const input = earlier?.input ?? asked
  const model = await modelOf(owner, projectId, projectKey)
  const answer = await ask(owner, model, { kind: 'show', input, timeoutMs: SHOW_MS }, signal)
  const elements = typeof answer.shown === 'number' ? answer.shown : 0
  const answerId = again ?? actingTurn()?.answerMessageId
  const kept = answerId && input.mode !== 'clear' && elements > 0
  await replaceShowing(owner, kept ? { answerId, projectId, instanceId: model.instance.id, input, elements } : null, new Date())
  await tellPerson(owner, { kind: 'cad.shown' })
  return answer
}

export async function getShown(session: AuthorizedSession, projectId: string, answerId: string): Promise<CadShownView> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  const [row, live] = await Promise.all([findShowing(owner, projectId, answerId), listLiveModels(owner, new Date())])
  return {
    elements: row?.elements ?? 0,
    showing: row?.showing === true && live.some(({ instance }) => instance.id === row.instanceId),
  }
}
