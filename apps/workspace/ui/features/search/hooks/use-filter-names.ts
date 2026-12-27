'use client'

import { useCallback } from 'react'

import { useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import type { SearchResponse } from '@/lib/search/search-wire'
import type { FilterNames } from '../lib/active-filters'

export function useFilterNames(response: SearchResponse | null, currentUserId?: string): FilterNames {
  const t = useTranslations(searchCopy, 'filters')
  return useCallback<FilterNames>(
    (dimension, value) => {
      const named = response?.facets?.[dimension]?.find((facet) => facet.value === value)?.label
      if (named) return named
      if (dimension === 'project') return response?.sections.document?.hits.find((hit) => hit.projectId === value)?.projectName ?? null
      return value === currentUserId ? t('me') : null
    },
    [response, currentUserId, t]
  )
}
