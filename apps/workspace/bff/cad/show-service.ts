import 'server-only'
import { actingReaderIsAgent, actingTurn } from '@/lib/agent-api/acting-session'
import { callDecisionSource } from '@/lib/agent-api/person-decision'
import type { AuthorizedSession } from '@/lib/auth/types'
import { NotFoundError } from '@/lib/api/errors'
import { ask, modelOf, personOf } from './ask'
import { requireCadProject } from './connection-service'
import { listLiveModels, type LiveModel } from './device-repository'
import { tellPerson, type CadOwner } from './live'
import { pictureOf } from './picture'
import { endOtherShowing, findShowing, replaceShowing } from './showing-repository'
import { colorsWithoutElements, namedElements } from './shown-groups'
import type { CadShownView } from './wire'
import type { CadShowCall, CadShowInput, CadShowRequest } from './show-wire'
import { shownView } from './shown-view'

const SHOW_MS = 20_000
const READ_MS = 20_000

const countOf = (value: unknown): number | null => (typeof value === 'number' ? value : null)

/** What the agent shows during a turn stays with its answer, which can end it or show it again. The person's own press moves their view, and the agent's only with `zoom: true`. */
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
  const { bringsIntoView, ...view } = shownView(asked, callDecisionSource() !== 'agent', earlier?.input)
  const model = await modelOf(owner, projectId, projectKey)
  const readRows = (chosen: Record<string, unknown>) => ask(owner, model, { kind: 'elements', input: chosen, timeoutMs: READ_MS }, signal)
  const input: CadShowInput = {
    mode: earlier?.input.mode ?? asked.mode,
    groups: earlier?.input.groups ?? (await namedElements(asked.groups, readRows)),
    ...view,
  }
  const call: CadShowCall = { ...input, bringsIntoView }
  const { plan: drawn, ...answer } = await ask(owner, model, { kind: 'show', input: call, timeoutMs: SHOW_MS }, signal)
  const plan = pictureOf({ plan: drawn })?.plan ?? null
  const elements = countOf(answer.found) ?? countOf(answer.shown) ?? 0
  const painted = input.mode === 'highlight' && (countOf(answer.shown) ?? 0) > 0
  const answerId = again ?? actingTurn()?.answerMessageId
  const kept =
    answerId && input.mode !== 'clear' && elements > 0
      ? { answerId, projectId, instanceId: model.instance.id, input, elements, plan, showing: painted, paintedNothing: !painted && input.mode === 'highlight' }
      : null
  await replaceShowing(owner, kept, new Date())
  await tellPerson(owner, { kind: 'cad.shown' })
  const unused = colorsWithoutElements(input.groups)
  const told = unused.length > 0 ? { ...answer, matchedNothing: unused } : answer
  return plan && !actingReaderIsAgent() ? { ...told, plan } : told
}

/** A view the agent opens is seen as it is, not through what an earlier answer dimmed. */
export async function endEarlierHighlight(owner: CadOwner, model: LiveModel, signal?: AbortSignal): Promise<void> {
  if (!(await endOtherShowing(owner, actingTurn()?.answerMessageId))) return
  await ask(owner, model, { kind: 'show', input: { mode: 'clear', groups: [], zoom: false }, timeoutMs: SHOW_MS }, signal)
  await tellPerson(owner, { kind: 'cad.shown' })
}

export async function getShown(session: AuthorizedSession, projectId: string, answerId: string): Promise<CadShownView> {
  await requireCadProject(session, projectId, 'project:view')
  const owner = personOf(session)
  const [row, live] = await Promise.all([findShowing(owner, projectId, answerId), listLiveModels(owner, new Date())])
  return {
    elements: row?.elements ?? 0,
    showing: row?.showing === true && live.some(({ instance }) => instance.id === row.instanceId),
    paintedNothing: row?.paintedNothing === true,
    plan: actingReaderIsAgent() ? null : (row?.plan ?? null),
  }
}
