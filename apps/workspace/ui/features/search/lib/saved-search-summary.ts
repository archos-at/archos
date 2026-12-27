import type { SavedSearchView } from '@/lib/search/saved-search-client'
import { activeFilters, type ActiveFilter } from './active-filters'
import { fromSearchBody } from './search-url'

export interface SavedSearchSummaryWords {
  quote: (text: string) => string
  register: string
  filter: (filter: ActiveFilter) => string
  everything: string
}

const SEPARATOR = ' · '

export function savedSearchSummary({ query, display }: Pick<SavedSearchView, 'query' | 'display'>, words: SavedSearchSummaryWords): string {
  const state = fromSearchBody(query, null, display)
  const text = state.text.trim()
  const parts = [
    ...(text ? [words.quote(text)] : []),
    ...(state.view === 'register' ? [words.register] : []),
    ...activeFilters(state).map(words.filter),
  ]
  return parts.length > 0 ? parts.join(SEPARATOR) : words.everything
}
