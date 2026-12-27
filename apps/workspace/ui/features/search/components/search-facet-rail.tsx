'use client'

import type { JSX, ReactNode, Ref } from 'react'
import { useRef, useState } from 'react'

import { PresentRows } from '@/components/motion/presence-list'
import { MovingRows } from '@/components/motion/moving-rows'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import { SEARCH_FACET_DIMENSIONS, type SearchFacetDimension, type SearchResponse } from '@/lib/search/search-wire'
import { useSearchLabels } from '../hooks/use-search-labels'
import { useStandingFacets, type StandingFacet } from '../hooks/use-standing-facets'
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
  const standing = useStandingFacets(facets, state)
  if (!standing) return null
  const dimensions = SEARCH_FACET_DIMENSIONS.filter(
    (dimension) => (dimension !== 'project' || showProjects) && (Boolean(standing[dimension]?.length) || Boolean(extras?.[dimension]))
  )
  return (
    <>
      <PresentRows>
        {dimensions.map((dimension) => (
          <FacetGroup key={dimension} dimension={dimension} values={standing[dimension] ?? []} state={state} onToggle={onToggle} extra={extras?.[dimension]} />
        ))}
      </PresentRows>
      <Arrival>
        {withoutDetails ? <QuietLine testId="search-facets-without-details">{t('withoutDetails', { count: withoutDetails })}</QuietLine> : null}
      </Arrival>
    </>
  )
}

function FacetGroup({
  dimension,
  values,
  state,
  onToggle,
  extra,
  ref,
}: {
  dimension: SearchFacetDimension
  values: StandingFacet[]
  state: SearchUrlState
  onToggle: (dimension: SearchFacetDimension, value: string) => void
  extra?: ReactNode
  ref?: Ref<HTMLElement>
}): JSX.Element {
  const t = useTranslations(searchCopy, 'facets')
  const labels = useSearchLabels()
  const [expanded, setExpanded] = useState(false)
  const [find, setFind] = useState('')
  const active = (facet: StandingFacet): boolean => isFacetActive(state, dimension, facet.value)
  const needle = find.trim().toLocaleLowerCase()
  const shown = expanded
    ? needle === ''
      ? values
      : values.filter((facet) => active(facet) || labels.facetValue(dimension, facet).toLocaleLowerCase().includes(needle))
    : values.filter((facet, index) => index < FACET_PREVIEW || active(facet))
  const title = t(dimension)
  const options = useRef<HTMLDivElement>(null)
  const order = needle === '' ? shown.map((facet) => facet.value).join('\n') : needle
  useHeightGlide(options, order)
  return (
    <RailSection ref={ref} title={title} testId={`search-facet-${dimension}`}>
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
      <div ref={options} className="flex min-w-0 flex-col">
        <MovingRows listRef={options} order={order}>
          {shown.map((facet) => (
            <FacetOption
              key={facet.value}
              label={labels.facetValue(dimension, facet)}
              count={facet.count}
              active={active(facet)}
              onToggle={() => onToggle(dimension, facet.value)}
              testId={`search-facet-${dimension}-${facet.value}`}
            />
          ))}
        </MovingRows>
      </div>
      {values.length > FACET_PREVIEW && (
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
            {expanded ? t('showFewer') : t('showAll', { count: values.length })}
          </Button>
        </RailAction>
      )}
      {extra}
    </RailSection>
  )
}
