'use client'

import type { JSX, ReactNode } from 'react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import { SEARCH_FACET_DIMENSIONS, type FacetCount, type SearchFacetDimension, type SearchResponse } from '@/lib/search/search-wire'
import { useSearchLabels } from '../hooks/use-search-labels'
import { isFacetActive } from '../lib/search-facets'
import type { SearchUrlState } from '../lib/search-url'
import { FacetFind, FacetOption, QuietLine, RailAction, RailSection } from './search-atoms'

const FACET_PREVIEW = 6

export interface SearchFacetRailProps {
  state: SearchUrlState
  facets: SearchResponse['facets']
  withoutDetails?: number | null
  onToggle: (dimension: SearchFacetDimension, value: string) => void
  showProjects: boolean
  extras?: Partial<Record<SearchFacetDimension, ReactNode>>
}

export function SearchFacetRail({ state, facets, withoutDetails = null, onToggle, showProjects, extras }: SearchFacetRailProps): JSX.Element | null {
  const t = useTranslations(searchCopy, 'facets')
  if (!facets) return null
  const dimensions = SEARCH_FACET_DIMENSIONS.filter((dimension) => (dimension === 'project' ? showProjects : true))
  return (
    <>
      {dimensions.map((dimension) => (
        <FacetGroup key={dimension} dimension={dimension} values={facets[dimension] ?? []} state={state} onToggle={onToggle} extra={extras?.[dimension]} />
      ))}
      {withoutDetails ? <QuietLine testId="search-facets-without-details">{t('withoutDetails', { count: withoutDetails })}</QuietLine> : null}
    </>
  )
}

function FacetGroup({
  dimension,
  values,
  state,
  onToggle,
  extra,
}: {
  dimension: SearchFacetDimension
  values: FacetCount[]
  state: SearchUrlState
  onToggle: (dimension: SearchFacetDimension, value: string) => void
  extra?: ReactNode
}): JSX.Element | null {
  const t = useTranslations(searchCopy, 'facets')
  const labels = useSearchLabels()
  const [expanded, setExpanded] = useState(false)
  const [find, setFind] = useState('')
  if (values.length === 0 && !extra) return null
  const sorted = [...values].sort((a, b) => Number(isFacetActive(state, dimension, b.value)) - Number(isFacetActive(state, dimension, a.value)) || b.count - a.count)
  const needle = find.trim().toLocaleLowerCase()
  const shown = expanded
    ? needle === ''
      ? sorted
      : sorted.filter((facet) => isFacetActive(state, dimension, facet.value) || labels.facetValue(dimension, facet).toLocaleLowerCase().includes(needle))
    : sorted.slice(0, FACET_PREVIEW)
  const title = t(dimension)
  return (
    <RailSection title={title} testId={`search-facet-${dimension}`}>
      {expanded ? (
        <FacetFind>
          <Input
            type="search"
            value={find}
            onChange={(event) => setFind(event.target.value)}
            placeholder={t('findPlaceholder')}
            aria-label={t('findLabel', { dimension: title })}
            data-testid={`search-facet-${dimension}-find`}
          />
        </FacetFind>
      ) : null}
      {shown.map((facet) => (
        <FacetOption
          key={facet.value}
          label={labels.facetValue(dimension, facet)}
          count={facet.count}
          active={isFacetActive(state, dimension, facet.value)}
          onToggle={() => onToggle(dimension, facet.value)}
          testId={`search-facet-${dimension}-${facet.value}`}
        />
      ))}
      {sorted.length > FACET_PREVIEW && (
        <RailAction>
          <Button
            type="button"
            variant="link"
            size="sm"
            data-attr="search-facet-expand"
            onClick={() => {
              setExpanded((open) => !open)
              setFind('')
            }}
          >
            {expanded ? t('showFewer') : t('showAll', { count: sorted.length })}
          </Button>
        </RailAction>
      )}
      {extra}
    </RailSection>
  )
}
