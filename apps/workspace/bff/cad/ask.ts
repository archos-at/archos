import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { CadCall } from '@/lib/db/schema/cad'
import { untilAnswered } from '@/lib/realtime/until-answered'
import { dropCall, findCall, insertCall, takeFinishedCall } from './call-repository'
import { listLiveModels, type LiveModel } from './device-repository'
import { callFailure, noAnswer, noModel, severalModels, tooManyCalls, type OpenModel, type OpenModelLink } from './errors'
import { callTopic, wakeDevice, type CadOwner } from './live'
import { personIsWaiting } from './person-waits'
import type { CadCallKind, CadCallPurpose, CadChangeRow } from './wire'

const CALLS_OF_ONE_SCRIPT = 50
const SCRIPTS_AT_ONCE = 2
const MAX_WAITING_CALLS = CALLS_OF_ONE_SCRIPT * SCRIPTS_AT_ONCE
const ANSWER_MARGIN_MS = 3_000

export const personOf = (session: Pick<AuthorizedSession, 'organizationId' | 'userId'>): CadOwner => ({
  organizationId: session.organizationId,
  userId: session.userId,
})

const linkOf = (model: LiveModel, projectId: string): OpenModelLink =>
  model.linkedProjectId === null ? 'no_project' : model.linkedProjectId === projectId ? 'this_project' : 'other_project'

const openModels = (live: readonly LiveModel[], projectId: string): OpenModel[] => {
  const open = live.map((model) => ({ name: model.instance.projectName, link: linkOf(model, projectId) }))
  return [...new Map(open.map((model) => [`${model.link}:${model.name}`, model])).values()]
}

export async function modelOf(owner: CadOwner, projectId: string, projectKey?: string): Promise<LiveModel> {
  const live = await listLiveModels(owner, new Date())
  const models = live.filter((model) => model.linkedProjectId === projectId && (!projectKey || model.instance.projectKey === projectKey))
  const [first, ...others] = models
  if (!first) throw noModel(openModels(live, projectId))
  if (others.some((model) => model.instance.projectKey !== first.instance.projectKey)) {
    throw severalModels(models.map(({ instance }) => ({ projectKey: instance.projectKey, projectName: instance.projectName })))
  }
  return lastUsed(models)
}

export const lastUsed = (models: readonly LiveModel[]): LiveModel =>
  models.reduce((latest, model) => (model.instance.usedAt > latest.instance.usedAt ? model : latest))

export interface CadQuestion {
  kind: CadCallKind
  input: unknown
  purpose?: CadCallPurpose
  leftOutRows?: CadChangeRow[]
  timeoutMs: number
}

export async function place(owner: CadOwner, model: LiveModel, question: CadQuestion): Promise<CadCall | 'change_taken'> {
  const call = await insertCall(
    owner,
    {
      deviceId: model.instance.deviceId,
      instanceId: model.instance.id,
      kind: question.kind,
      input: question.input,
      personWaits: personIsWaiting(),
      purpose: question.purpose ?? null,
      leftOutRows: question.leftOutRows,
      deadlineAt: new Date(Date.now() + question.timeoutMs),
    },
    MAX_WAITING_CALLS
  )
  if (call === 'too_many') throw tooManyCalls()
  if (call === 'no_device') throw noModel()
  if (call !== 'change_taken') await wakeDevice(model.instance.deviceId)
  return call
}

/** The call once the machine answered it, left where it is. Null when the wait ended first. */
export async function finishedCall(owner: CadOwner, callId: string, waitMs: number, signal?: AbortSignal): Promise<CadCall | 'gone' | null> {
  const seen = await untilAnswered(
    callTopic(callId),
    async () => {
      const call = await findCall(owner, callId)
      return call === null || call.finishedAt !== null ? { call } : null
    },
    { waitMs, signal }
  )
  return seen ? (seen.call ?? 'gone') : null
}

export async function awaitCall(owner: CadOwner, callId: string, waitMs: number, signal?: AbortSignal): Promise<CadCall | null> {
  const finished = await finishedCall(owner, callId, waitMs, signal)
  return finished && finished !== 'gone' ? takeFinishedCall(owner, callId) : null
}

/** A question whose answer only whoever asked can use: when nobody waits any more, it is taken back. */
export async function ask(owner: CadOwner, model: LiveModel, question: CadQuestion, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const placed = await place(owner, model, question)
  if (placed === 'change_taken') throw noAnswer()
  const call = await awaitCall(owner, placed.id, question.timeoutMs + ANSWER_MARGIN_MS, signal)
  if (!call) {
    await dropCall(owner, placed.id)
    throw noAnswer()
  }
  if (call.error) throw callFailure(call.error)
  return call.result as Record<string, unknown>
}
