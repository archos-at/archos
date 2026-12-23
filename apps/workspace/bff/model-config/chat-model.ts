import 'server-only'
import { getActiveCredentialProvider } from '@/lib/llm-credentials/service'
import { getAgentGroup } from './agent-groups'
import { getGroupDefaultSources, getWorkflowLlmBaseUrls } from './backend-defaults'
import { fetchModelCatalog, type OpenRouterModel } from './openrouter'
import { targetsPlatformProvider } from './platform-provider'
import { getActiveModelOverrides } from './service'
import { resolveEffectiveGroupModels } from './zdr-coverage'

const CHAT_GROUP = 'agent'

export interface CatalogueName {
  model: string
  maker: string | null
}

/** The catalogue writes "Maker: Model"; a name it copied from the id names nobody. */
export function catalogueName(models: readonly OpenRouterModel[], id: string): CatalogueName | null {
  const entry = models.find((model) => model.id === id)
  const name = entry?.name.trim()
  if (!entry || !name || name === entry.id) return null
  const at = name.indexOf(': ')
  const model = at > 0 ? name.slice(at + 2).trim() : ''
  return model ? { model, maker: name.slice(0, at).trim() } : { model: name, maker: null }
}

async function chatGoesToPlatformProvider(organizationId: string): Promise<boolean> {
  const credential = await getActiveCredentialProvider(organizationId)
  if (credential !== null) return credential === 'openrouter'
  const baseUrls = await getWorkflowLlmBaseUrls()
  const refs = getAgentGroup(CHAT_GROUP)?.configLlmRefs ?? []
  return refs.length > 0 && refs.every((ref) => targetsPlatformProvider(baseUrls[ref]))
}

export async function chatModelName(organizationId: string): Promise<CatalogueName | null> {
  try {
    if (!(await chatGoesToPlatformProvider(organizationId))) return null
    const [orgOverrides, inherited] = await Promise.all([getActiveModelOverrides(organizationId), getGroupDefaultSources()])
    const chat = resolveEffectiveGroupModels(orgOverrides, inherited).find((entry) => entry.group === CHAT_GROUP)
    if (!chat?.source || chat.modelIds.length !== 1) return null
    return catalogueName(await fetchModelCatalog(), chat.modelIds[0])
  } catch (error) {
    console.warn('[Model Config] The model that answers chat questions is unknown:', error)
    return null
  }
}
