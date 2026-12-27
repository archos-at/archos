'use client'

import { useState } from 'react'

import { SEARCH_FACET_DIMENSIONS, type FacetCount, type SearchFacetDimension, type SearchResponse } from '@/lib/search/search-wire'
import { isFacetActive } from '../lib/search-facets'
import type { SearchUrlState } from '../lib/search-url'

/** A value a person can filter by; `count` is null where the last answer did not count it. */
export type StandingFacet = Omit<FacetCount, 'count'> & { count: number | null }

export type StandingFacets = Partial<Record<SearchFacetDimension, StandingFacet[]>>

type Facets = NonNullable<SearchResponse['facets']>

const byDimension = (valuesOf: (dimension: SearchFacetDimension) => StandingFacet[]): StandingFacets =>
  Object.fromEntries(SEARCH_FACET_DIMENSIONS.flatMap((dimension) => {
    const values = valuesOf(dimension)
    return values.length > 0 ? [[dimension, values]] : []
  }))

function ranked(facets: Facets, state: SearchUrlState): StandingFacets {
  return byDimension((dimension) => {
    const ticked = ({ value }: FacetCount): number => Number(isFacetActive(state, dimension, value))
    return [...(facets[dimension] ?? [])].sort((a, b) => ticked(b) - ticked(a) || b.count - a.count)
  })
}

function recounted(standing: StandingFacets, answered: StandingFacets): StandingFacets {
  return byDimension((dimension) => {
    const counted = new Map(answered[dimension]?.map((facet) => [facet.value, facet]))
    const held = (standing[dimension] ?? []).map((facet) => counted.get(facet.value) ?? { ...facet, count: null })
    const known = new Set(held.map(({ value }) => value))
    return [...held, ...(answered[dimension] ?? []).filter(({ value }) => !known.has(value))]
  })
}

/** What a person can filter by keeps its place and stays on offer while they tick one value after the other. The first answer to a new question sorts afresh. */
export function useStandingFacets(facets: SearchResponse['facets'], state: SearchUrlState): StandingFacets | null {
  const [seen, setSeen] = useState<{ facets: Facets; question: string; standing: StandingFacets } | null>(null)
  if (!facets) return null
  if (seen?.facets === facets) return seen.standing

  const answered = ranked(facets, state)
  const standing = seen?.question === state.text ? recounted(seen.standing, answered) : answered
  setSeen({ facets, question: state.text, standing })
  return standing
}
