import 'server-only'
import { namedPlaces } from './named-place'
import { knowledgeContextAtPlace, knowledgeContextForTurn } from './service'
import { MAX_SITE_PLACES, type KnowledgeContext } from './wire'

export async function knowledgeContextForQuestion(organizationId: string, projectId: string | null, question: string, whole = false): Promise<KnowledgeContext> {
  const context = await knowledgeContextForTurn(organizationId, projectId, undefined, null, 'operation')
  const { place, mentioned } = namedPlaces(question, context.sources ?? [], whole)
  const leaf = context.gate.leaves[0]
  const site = new Set(leaf ? (context.chains[leaf.territoryId] ?? [leaf.territoryId]) : [])
  const elsewhere = mentioned.filter((mention) => !site.has(mention.territoryId)).map((mention) => mention.choice)
  if (!place || site.has(place)) return elsewhere.length > 0 ? { ...context, placesMentioned: elsewhere.slice(0, MAX_SITE_PLACES) } : context
  try {
    const placed = await knowledgeContextAtPlace(organizationId, projectId, place)
    const others = mentioned.filter((mention) => mention.territoryId !== place).map((mention) => mention.choice)
    return others.length > 0 ? { ...placed, placesMentioned: others.slice(0, MAX_SITE_PLACES) } : placed
  } catch (error) {
    console.error('[knowledge_context_page_read=false] the knowledge context could not be read for a place named in the question', { organizationId, error })
    return context
  }
}
