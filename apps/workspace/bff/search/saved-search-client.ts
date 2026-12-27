import { collectPages, MAX_PAGE_LIMIT } from '@/lib/api/offset-page'
import type { SavedSearchDisplay, SavedSearchListResponse, SavedSearchView } from './saved-search-wire'
import type { SearchBody, SearchScopeQuery } from './search-wire'

export type { SavedSearchView }

export interface SavedSearchDraft {
  name: string
  scope: SearchScopeQuery
  query: SearchBody
  display?: SavedSearchDisplay
  shared: boolean
}

export class SavedSearchError extends Error {
  constructor(readonly status: number) {
    super(`saved search request failed (${status})`)
    this.name = 'SavedSearchError'
  }
}

const BASE = '/api/search/saved'
const JSON_HEADERS = { 'content-type': 'application/json' }

async function read<T>(response: Response): Promise<T> {
  if (!response.ok) throw new SavedSearchError(response.status)
  return (await response.json()) as T
}

export async function listSavedSearches(): Promise<SavedSearchView[]> {
  return collectPages(async (cursor) => {
    const query = new URLSearchParams({ limit: String(MAX_PAGE_LIMIT), ...(cursor ? { cursor } : {}) })
    const page = await read<SavedSearchListResponse>(await fetch(`${BASE}?${query}`))
    return { items: page.savedSearches, nextCursor: page.nextCursor }
  })
}

export async function createSavedSearch(draft: SavedSearchDraft): Promise<SavedSearchView> {
  const body = await read<{ savedSearch: SavedSearchView }>(
    await fetch(BASE, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(draft) })
  )
  return body.savedSearch
}

export async function updateSavedSearch(id: string, patch: { name?: string; shared?: boolean }): Promise<void> {
  const response = await fetch(`${BASE}/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: JSON_HEADERS,
    body: JSON.stringify(patch),
  })
  if (!response.ok) throw new SavedSearchError(response.status)
}

export async function deleteSavedSearch(id: string): Promise<void> {
  const response = await fetch(`${BASE}/${encodeURIComponent(id)}`, { method: 'DELETE' })
  if (!response.ok) throw new SavedSearchError(response.status)
}
