'use client'

import { useMemo } from 'react'

import { activeFilters, type FilterNames } from '../lib/active-filters'
import { suggestSavedSearchName } from '../lib/saved-search-name'
import type { SearchUrlState } from '../lib/search-url'
import { useSearchLabels } from './use-search-labels'

const UNNAMED: FilterNames = () => null

export function useSuggestedSearchName(state: SearchUrlState, names: FilterNames = UNNAMED): string {
  const labels = useSearchLabels()
  return useMemo(
    () => suggestSavedSearchName(state.text, activeFilters(state).map((filter) => labels.filterValue(filter, names))),
    [state, labels, names]
  )
}
