import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { NotFoundError, UpstreamError } from '@/lib/api/errors'
import { ask, awaitCall, modelOf, personOf, place } from './ask'
import { findChange, insertChange } from './change-repository'
import { withdrawQueuedCall } from './call-repository'
import { requireCadProject } from './connection-service'
import { noAnswer } from './errors'
import { tellPerson } from './live'
import { releaseCalls } from './sweep'
import { changeView } from './views'
import {
  cadRehearsalSchema,
  type CadChangeInput,
  type CadChangeView,
  type CadShowInput,
  type CadModelRead,
} from './wire'

const READ_MS = 45_000
const SHOW_MS = 20_000
const REHEARSE_MS = 90_000
const APPLY_MS = 180_000
const APPLY_WAIT_MS = 100_000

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
  return ask(owner, await modelOf(owner, projectId, projectKey), { kind: 'show', input, timeoutMs: SHOW_MS }, signal)
}

export async function previewChange(
  session: AuthorizedSession,
  projectId: string,
  { projectKey, ...input }: CadChangeInput & { projectKey?: string },
  signal?: AbortSignal
): Promise<CadChangeView> {
  await requireCadProject(session, projectId, 'project:edit')
  const owner = personOf(session)
  const model = await modelOf(owner, projectId, projectKey)
  const rehearsal = cadRehearsalSchema.safeParse(await ask(owner, model, { kind: 'rehearse', input, timeoutMs: REHEARSE_MS }, signal))
  if (!rehearsal.success) throw new UpstreamError('The CAD program sent a preview that could not be read.')
  const change = await insertChange(owner, {
    projectId,
    projectKey: model.instance.projectKey,
    cadProjectName: model.instance.projectName,
    input,
    basis: rehearsal.data.basis,
    changes: rehearsal.data.changes,
  })
  await tellPerson(owner, { kind: 'cad.change', projectId, changeId: change.id })
  return changeView(change)
}

export async function getChange(session: AuthorizedSession, projectId: string, changeId: string): Promise<CadChangeView> {
  await requireCadProject(session, projectId, 'project:view')
  const change = await findChange(personOf(session), projectId, changeId)
  if (!change) throw new NotFoundError('Change not found')
  return changeView(change)
}

/** Applied once at most: asked again, it answers how the first time went. */
export async function applyChange(session: AuthorizedSession, projectId: string, changeId: string): Promise<CadChangeView> {
  requirePersonDecision('applying a change to the open model')
  await requireCadProject(session, projectId, 'project:edit')
  const owner = personOf(session)
  await releaseCalls(owner, new Date())
  const change = await findChange(owner, projectId, changeId)
  if (!change) throw new NotFoundError('Change not found')
  if (change.status !== 'previewed') return changeView(change)
  const call = await place(owner, await modelOf(owner, projectId, change.projectKey), {
    kind: 'apply',
    input: { ...change.input, basis: change.basis },
    purpose: { use: 'change', changeId, projectId },
    timeoutMs: APPLY_MS,
  })
  if (call !== 'change_taken') {
    await tellPerson(owner, { kind: 'cad.change', projectId, changeId })
    const finished = await awaitCall(owner, call.id, APPLY_WAIT_MS)
    if (!finished && (await withdrawQueuedCall(owner, call.id))) {
      await tellPerson(owner, { kind: 'cad.change', projectId, changeId })
      throw noAnswer()
    }
  }
  return getChange(session, projectId, changeId)
}
