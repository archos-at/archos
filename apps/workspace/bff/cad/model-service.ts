import 'server-only'
import type { AuthorizedSession } from '@/lib/auth/types'
import { ask, modelOf, personOf } from './ask'
import { requireCadProject } from './connection-service'
import { elementSearch } from './older-connector'
import { endEarlierHighlight, keepElementsRead } from './show-service'
import type { CadModelRead } from './wire'
import { isRecord } from '@/lib/agent-api/json-record'

const READ_MS = 45_000

const guidsOf = (rows: unknown): string[] =>
  Array.isArray(rows) ? rows.flatMap((row) => (isRecord(row) && typeof row.guid === 'string' ? [row.guid] : [])) : []
const LOOK =
  'The person sees another view now. Look with `project_get_current_view_image` before you describe it, and take its picture for that view only where its answer says `showsWindowInFront: true`.'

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
  const model = await modelOf(owner, projectId, projectKey)
  const answerTo = (input: Record<string, unknown>) => ask(owner, model, { kind: view, input, timeoutMs: READ_MS }, signal)
  if (view === 'elements') {
    const { readRows, missed } = elementSearch(answerTo)
    const found = await readRows(question)
    if (!('selected' in asked && asked.selected)) await keepElementsRead(owner, projectId, model, guidsOf(found.rows))
    return { ...found, ...missed() }
  }
  const { screen, ...found } = await answerTo(question)
  if (screen !== true) return found
  await endEarlierHighlight(owner, model, signal)
  return { ...found, next: LOOK }
}
