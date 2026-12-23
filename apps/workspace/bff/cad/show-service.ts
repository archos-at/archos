import 'server-only'
import { actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import { ask, modelOf, personOf } from './ask'
import { requireCadProject } from './connection-service'
import { listLiveModels, type LiveModel } from './device-repository'
import { tellPerson, type CadOwner } from './live'
import { pictureOf } from './picture'
import { endOtherShowing, findShowing, replaceShowing } from './showing-repository'
import { namedElements } from './shown-groups'
import type { CadShownView } from './wire'
import type { CadShowInput, CadShowRequest } from './show-wire'

const SHOW_MS = 20_000
const READ_MS = 20_000

const countOf = (value: unknown): number | null => (typeof value === 'number' ? value : null)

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
  const model = await modelOf(owner, projectId, projectKey)
  const readRows = (chosen: Record<string, unknown>) => ask(owner, model, { kind: 'elements', input: chosen, timeoutMs: READ_MS }, signal)
  const input = earlier?.input ?? { ...asked, groups: await namedElements(asked.groups, readRows) }
  const { plan: drawn, ...answer } = await askToShow(owner, model, input, signal)
  const plan = pictureOf({ plan: drawn })?.plan ?? null
  const elements = countOf(answer.marked) ?? countOf(answer.shown) ?? 0
  const answerId = again ?? actingTurn()?.answerMessageId
  const kept = answerId && input.mode !== 'clear' && elements > 0
  await replaceShowing(owner, kept ? { answerId, projectId, instanceId: model.instance.id, input, elements, plan } : null, new Date())
  await tellPerson(owner, { kind: 'cad.shown' })
  return plan && !actingReaderIsAgent() ? { ...answer, plan } : answer
}

/** A view the agent opens is seen as it is, not through what an earlier answer dimmed. */
export async function endEarlierHighlight(owner: CadOwner, model: LiveModel, signal?: AbortSignal): Promise<void> {
  if (!(await endOtherShowing(owner, actingTurn()?.answerMessageId))) return
  await askToShow(owner, model, { mode: 'clear', groups: [], zoom: false }, signal)
  await tellPerson(owner, { kind: 'cad.shown' })
}

const isRefusedInput = (details: unknown): boolean =>
  typeof details === 'object' && details !== null && 'reason' in details && details.reason === 'invalid'

/** A connector from before the choice of a window refuses the word and shows in the window that is open. */
async function askToShow(
  owner: CadOwner,
  model: LiveModel,
  { window, ...input }: CadShowInput,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const shownWith = (asked: CadShowInput) => ask(owner, model, { kind: 'show', input: asked, timeoutMs: SHOW_MS }, signal)
  if (window === undefined || window === 'current') return shownWith(input)
  try {
    return await shownWith({ ...input, window })
  } catch (error) {
    if (error instanceof ApiError && isRefusedInput(error.details)) return shownWith(input)
    throw error
  }
}

export async function getShown(session: AuthorizedSession, projectId: string, answerId: string): Promise<CadShownView> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  const [row, live] = await Promise.all([findShowing(owner, projectId, answerId), listLiveModels(owner, new Date())])
  return {
    elements: row?.elements ?? 0,
    showing: row?.showing === true && live.some(({ instance }) => instance.id === row.instanceId),
    plan: actingReaderIsAgent() ? null : (row?.plan ?? null),
  }
}
