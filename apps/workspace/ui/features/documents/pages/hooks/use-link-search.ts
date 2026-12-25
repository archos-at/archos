'use client'

import { useEffect, useState } from 'react'
import { postSearch } from '@/features/search'
import type { DocumentHit, ProjectHit, SearchScopeQuery } from '@/lib/search/search-wire'

const PAUSE_MS = 150

export interface LinkSearch {
  readonly documents: readonly DocumentHit[]
  readonly projects: readonly ProjectHit[]
  readonly isLoading: boolean
  /** A shelf did not answer, so what is missing from the hits may still exist. */
  readonly failed: boolean
}

const NOTHING: LinkSearch = { documents: [], projects: [], isLoading: false, failed: false }

const OFFICE: readonly SearchScopeQuery[] = [{ scope: 'office' }]
const OFFICE_AND_OWN: readonly SearchScopeQuery[] = [...OFFICE, { scope: 'personal' }]

/** The office search leaves out what lies on one's own shelf; `withOwn` asks for that beside it. */
export function useLinkSearch(query: string, nearProjectId: string | null, limit: number, withOwn = false): LinkSearch {
  const [search, setSearch] = useState({ query: '', found: NOTHING })
  useEffect(() => {
    if (query === '') return
    const leaving = new AbortController()
    const timer = window.setTimeout(() => {
      const asked = { text: query, limit, facets: false, kinds: ['document' as const, 'project' as const], ...(nearProjectId ? { nearProjectId } : {}) }
      void Promise.allSettled((withOwn ? OFFICE_AND_OWN : OFFICE).map((scope) => postSearch(scope, asked, leaving.signal))).then((settled) => {
        if (leaving.signal.aborted) return
        const answers = settled.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []))
        setSearch({
          query,
          found: {
            documents: answers.flatMap(({ sections }) => sections.document?.hits ?? []),
            projects: answers.flatMap(({ sections }) => sections.project?.hits ?? []),
            isLoading: false,
            failed: answers.length < settled.length,
          },
        })
      })
    }, PAUSE_MS)
    return () => {
      window.clearTimeout(timer)
      leaving.abort()
    }
  }, [query, nearProjectId, limit, withOwn])
  if (query === '') return NOTHING
  return search.query === query ? search.found : { ...search.found, isLoading: true }
}
