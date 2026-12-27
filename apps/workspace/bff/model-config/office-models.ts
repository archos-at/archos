import 'server-only'
import { getGroupDefaultSources } from './backend-defaults'
import { makerOf, modelName, type ModelMaker, type OfficeModels } from './model-makers'
import { fetchModelCatalog, type OpenRouterModel } from './openrouter'
import { getActiveModelOverrides } from './service'
import { resolveEffectiveGroupModels } from './zdr-coverage'

/** The companies behind the models the office's work runs on now: its own choices, else the defaults it inherits. */
export async function officeModels(organizationId: string): Promise<OfficeModels | null> {
  try {
    const [orgOverrides, inherited, catalog] = await Promise.all([
      getActiveModelOverrides(organizationId),
      getGroupDefaultSources(),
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
    return { makers: [...makers.values()], modelsWithoutMaker }
  } catch (error) {
    console.warn('[Model Config] The models the office runs on are unknown:', error)
    return null
  }
}
