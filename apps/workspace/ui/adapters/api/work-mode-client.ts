import { workModeOfficeSchema, workModeViewSchema, type WorkMode, type WorkModeView } from '@/lib/autonomy/wire'
import { ApiRequestError } from './api-error'

const OWN = '/api/user/work-mode'
const OFFICE = '/api/organization/work-mode'

async function ask(path: string, body?: object): Promise<unknown> {
  const response = await fetch(
    path,
    body ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined
  )
  if (!response.ok) throw new ApiRequestError(`Request failed: ${response.status}`, response.status)
  return response.json()
}

export const readWorkMode = async (conversationId?: string | null): Promise<WorkModeView> =>
  workModeViewSchema.parse(await ask(conversationId ? `${OWN}?conversationId=${encodeURIComponent(conversationId)}` : OWN))

export const saveWorkMode = async (mode: WorkMode): Promise<WorkModeView> => workModeViewSchema.parse(await ask(OWN, { mode }))

export const saveOfficeWorkMode = async (on: boolean): Promise<boolean> => workModeOfficeSchema.parse(await ask(OFFICE, { on })).on
