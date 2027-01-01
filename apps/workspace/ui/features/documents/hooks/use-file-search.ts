'use client'

import { useCallback, useMemo } from 'react'
import { useAddressQuery } from '@/hooks/use-address-query'
import { withQueryParam } from '@/lib/documents/level-client'
import type { ShelfEndpoints } from '../lib/file-shelf'
import { useSemanticSearch, type SemanticSearchState } from './use-semantic-search'

type SearchScope = Pick<ShelfEndpoints, 'search' | 'searchBody'>

export interface FileSearch {
  query: string
  setQuery: (value: string) => void
  run: () => void
  clear: () => void
  canSearch: boolean
  semantic: SemanticSearchState
  suggestion?: string | null
  /** What was typed has not been asked for yet: what is loaded can say what matches, not that nothing does. */
  unasked?: boolean
}

export function useFileSearch(scope?: SearchScope, folderId: string | null = null): FileSearch {
  const [query, setQueryState] = useAddressQuery()
  const endpoint = scope?.search && folderId ? withQueryParam(scope.search, 'folderId', folderId) : scope?.search
  const bodyKey = JSON.stringify(scope?.searchBody ?? {})
  const extraBody = useMemo(() => JSON.parse(bodyKey) as Record<string, unknown>, [bodyKey])
  const semantic = useSemanticSearch({ endpoint: endpoint ?? '', extraBody })
  const canSearch = endpoint !== undefined

  const setQuery = useCallback(
    (value: string) => {
      setQueryState(value)
      if (semantic.active) semantic.reset()
    },
    [semantic, setQueryState]
  )

  const run = useCallback(() => {
    if (canSearch) semantic.run(query)
  }, [canSearch, query, semantic])

  const clear = useCallback(() => {
    setQueryState('')
    semantic.reset()
  }, [semantic, setQueryState])

  return { query, setQuery, run, clear, canSearch, semantic }
}
