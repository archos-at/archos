import 'server-only'
import { resolvePerson } from '@/lib/auth/person'
import { MODEL_SHARING_CHOICE_SETTING, MODEL_SHARING_SETTING, modelSharingChoiceRecord, settingsOf } from './model-sharing'
import type { ModelSharingChoice, ModelSharingStanding } from './organization-wire'

/** How the office's switch for copying CAD models stands, and who set it when, as the switch of one model says it. */
export async function modelSharingStanding(organizationId: string): Promise<ModelSharingStanding> {
  const settings = await settingsOf(organizationId)
  return { on: settings[MODEL_SHARING_SETTING] !== false, choice: await choiceOf(organizationId, settings) }
}

async function choiceOf(organizationId: string, settings: Record<string, unknown>): Promise<ModelSharingChoice> {
  if (!Object.hasOwn(settings, MODEL_SHARING_SETTING)) return { kind: 'default' }
  const recorded = modelSharingChoiceRecord.safeParse(settings[MODEL_SHARING_CHOICE_SETTING])
  if (!recorded.success) return { kind: 'unrecorded' }
  const person = await resolvePerson(organizationId, recorded.data.by).catch(() => null)
  return { kind: 'recorded', at: recorded.data.at, by: person?.name ?? null }
}
