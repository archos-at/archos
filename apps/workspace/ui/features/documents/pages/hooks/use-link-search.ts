'use client'

import { useEffect, useState } from 'react'
import { postSearch } from '@/features/search'
import type { DocumentHit, ProjectHit } from '@/lib/search/search-wire'

const PAUSE_MS = 150

export interface LinkSearch {
  readonly documents: readonly DocumentHit[]
  readonly projects: readonly ProjectHit[]
  readonly isLoading: boolean
}

const NOTHING: LinkSearch = { documents: [], projects: [], isLoading: false }

export function useLinkSearch(query: string, nearProjectId: string | null, limit: number): LinkSearch {
  const [search, setSearch] = useState({ query: '', found: NOTHING })
  useEffect(() => {
    if (query === '') return
    const leaving = new AbortController()
    const timer = window.setTimeout(() => {
      void postSearch({ scope: 'office' }, { text: query, limit, facets: false, kinds: ['document', 'project'], ...(nearProjectId ? { nearProjectId } : {}) }, leaving.signal)
        .then(({ sections }) => ({ documents: sections.document?.hits ?? [], projects: sections.project?.hits ?? [], isLoading: false }))
        .catch(() => NOTHING)
        .then((found) => {
          if (!leaving.signal.aborted) setSearch({ query, found })
        })
    }, PAUSE_MS)
    return () => {
      window.clearTimeout(timer)
      leaving.abort()
    }
  }, [query, nearProjectId, limit])
  if (query === '') return NOTHING
  return search.query === query ? search.found : { ...search.found, isLoading: true }
}
