import 'server-only'
import { getActiveCredentialProvider } from '@/lib/llm-credentials/service'
import { AGENT_GROUPS } from './agent-groups'
import { getGroupDefaultSources, getWorkflowLlmBaseUrls } from './backend-defaults'
import { makerOf, modelName, type ModelMaker, type OfficeModels } from './model-makers'
import { fetchModelCatalog, type OpenRouterModel } from './openrouter'
import { targetsPlatformProvider } from './platform-provider'
import { getActiveModelOverrides } from './service'
import { resolveEffectiveGroupModels } from './zdr-coverage'

async function goesToPlatformProvider(organizationId: string): Promise<boolean> {
  const credential = await getActiveCredentialProvider(organizationId)
  if (credential !== null) return credential === 'openrouter'
  const baseUrls = await getWorkflowLlmBaseUrls()
  const refs = AGENT_GROUPS.flatMap((group) => group.configLlmRefs)
  return refs.length > 0 && refs.every((ref) => targetsPlatformProvider(baseUrls[ref]))
}

/** The companies behind the models the office's work runs on now: its own choices, else the defaults it inherits. */
export async function officeModels(organizationId: string): Promise<OfficeModels | null> {
  try {
    const [orgOverrides, inherited, throughPlatformProvider, catalog] = await Promise.all([
      getActiveModelOverrides(organizationId),
      getGroupDefaultSources(),
      goesToPlatformProvider(organizationId),
      fetchModelCatalog().catch((): OpenRouterModel[] => []),
    ])
    const catalogNames = new Map(catalog.map(({ id, name }) => [id, name]))
    const modelIds = [...new Set(resolveEffectiveGroupModels(orgOverrides, inherited).flatMap(({ modelIds, source }) => (source ? modelIds : [])))]
    if (modelIds.length === 0) return null
    const makers = new Map<string, ModelMaker>()
    const modelsWithoutMaker: string[] = []
    for (const modelId of modelIds) {
      const maker = makerOf(modelId)
      if (!maker) modelsWithoutMaker.push(modelName(modelId, catalogNames.get(modelId)))
      else if (!makers.has(maker.company)) makers.set(maker.company, maker)
    }
    return { makers: [...makers.values()], modelsWithoutMaker, throughPlatformProvider }
  } catch (error) {
    console.warn('[Model Config] The models the office runs on are unknown:', error)
    return null
  }
}
