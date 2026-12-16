import { MAX_BINDING_TERRITORIES, MAX_CONTEXT_EDITIONS, type ContextEdition } from '../context/wire'
import type { KnowledgeGraph } from './graph'
import { inInterval } from './territory-chain'
import { nameOf } from './text'

export interface BoundEdition {
  id: string
  label: string
  corpusFiles: readonly string[]
}

export interface EditionBinding {
  editionId: string
  territoryIds: readonly string[]
  validFrom: string | null
  validTo: string | null
}

export interface EditionBindings {
  editions: readonly BoundEdition[]
  bindings: readonly EditionBinding[]
  territoryNames: ReadonlyMap<string, string>
}

export const NO_EDITION_BINDINGS: EditionBindings = { editions: [], bindings: [], territoryNames: new Map() }

export function editionsOn(held: EditionBindings, date: string): ContextEdition[] {
  const bindingIn = new Map<string, Set<string>>()
  for (const binding of held.bindings) {
    if (!inInterval(date, binding.validFrom, binding.validTo)) continue
    const names = bindingIn.get(binding.editionId) ?? new Set<string>()
    for (const id of binding.territoryIds) names.add(nameOf(held.territoryNames.get(id) ?? id))
    bindingIn.set(binding.editionId, names)
  }
  return [...held.editions]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, MAX_CONTEXT_EDITIONS)
    .map((edition) => ({
      editionId: edition.id,
      label: nameOf(edition.label),
      bindingIn: [...(bindingIn.get(edition.id) ?? [])].sort().slice(0, MAX_BINDING_TERRITORIES),
      corpusFiles: [...edition.corpusFiles].slice(0, 16),
    }))
}

const countryOfTerritory = (id: string): string | null => /^([A-Z]{2})(?:$|[-:])/.exec(id)?.[1] ?? null

export function editionBindingsOf(graph: KnowledgeGraph, countries: readonly string[]): EditionBindings {
  const wanted = new Set(countries)
  const workOf = (id: string, type: 'work' | 'edition') => graph.works.get(type === 'work' ? id : (graph.editions.get(id)?.workId ?? ''))
  const bindings: EditionBinding[] = graph.relations.flatMap((relation) => {
    if (relation.relationType !== 'makes_binding' || relation.toType !== 'edition' || !graph.editions.has(relation.toId)) return []
    const territoryIds = (workOf(relation.fromId, relation.fromType)?.territoryIds ?? []).filter((id) => wanted.has(countryOfTerritory(id) ?? ''))
    return territoryIds.length > 0 ? [{ editionId: relation.toId, territoryIds, validFrom: relation.validFrom, validTo: relation.validTo }] : []
  })
  const boundWorks = new Set(bindings.map((binding) => graph.editions.get(binding.editionId)?.workId))
  const editions = [...graph.editions.values()]
    .filter((edition) => boundWorks.has(edition.workId))
    .map((edition) => ({ id: edition.id, label: edition.label, corpusFiles: edition.corpusFiles }))
  const territoryNames = new Map(
    bindings.flatMap((binding) => binding.territoryIds).map((id) => [id, graph.territories.get(id)?.name ?? id] as const),
  )
  return { editions, bindings, territoryNames }
}
