import type { BimViewerElement } from './model-index'
import { elementName, readableElementName } from './model-menu'
import { humaniseIfcType } from './stage-model'

export const MODEL_SEARCH_LIMIT = 50

export interface ModelSearchResult {
  hits: readonly BimViewerElement[]
  all: readonly number[]
}

const fold = (text: string): string => text.toLocaleLowerCase('de')

function haystack(element: BimViewerElement, classLabel: string): string {
  return fold(
    [readableElementName(element.name), element.name, classLabel, humaniseIfcType(element.ifcType), element.storeyName, element.tag, element.globalId]
      .filter(Boolean)
      .join(' ')
  )
}

function rank(element: BimViewerElement, query: string): number {
  const name = fold(elementName(element))
  if (name.startsWith(query)) return 0
  if (name.includes(query)) return 1
  return 2
}

/** Every element whose name, class, storey, tag or GlobalId holds each word typed; names that start with the query first. */
export function searchElements(
  elements: readonly BimViewerElement[],
  query: string,
  classLabel: (ifcType: string) => string,
  limit = MODEL_SEARCH_LIMIT
): ModelSearchResult {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return { hits: [], all: [] }
  const folded = fold(query.trim())
  const matches = elements
    .filter((element) => {
      const text = haystack(element, classLabel(element.ifcType))
      return words.every((word) => text.includes(word))
    })
    .map((element) => ({ element, rank: rank(element, folded), name: elementName(element) }))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, 'de', { numeric: true }))
  return { hits: matches.slice(0, limit).map((match) => match.element), all: matches.map((match) => match.element.expressId) }
}
