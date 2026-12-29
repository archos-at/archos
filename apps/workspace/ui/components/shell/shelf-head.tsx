'use client'

import { Fragment, type JSX, type ReactNode } from 'react'

import { Arrival } from '@/components/motion/height-arrival'
import { CountPill } from '@/components/ui/count-pill'
import { PageHeader } from '@/components/ui/page-header'
import { CLAUSE_JOIN } from '@/lib/format'
import { cn } from '@/lib/utils'
import { SECTION_CONTENT_WIDTH, SECTION_HEADER_CLASS } from './section-layout'
import { PhoneBarActions, PhoneBarPlace } from './phone-bar-actions'
import { SectionPlaceLine, type SectionPlace } from './section-place'
import { SectionToolRow } from './section-tool-row'

export interface ShelfHeadProps {
  crumb: readonly string[]
  title: string
  count?: number | null
  place: SectionPlace | null
  phone: boolean
  tools: ReactNode
  toolsPending?: boolean
  toolsAtEnd?: boolean
  places?: ReactNode
  placesOnPhone?: boolean
  action?: ReactNode
  titleStart?: ReactNode
  titleEnd?: ReactNode
  'data-testid'?: string
}

export function ShelfHead({
  crumb,
  title,
  count = null,
  place: reached,
  phone,
  tools,
  toolsPending = false,
  toolsAtEnd = false,
  places,
  placesOnPhone = true,
  action,
  titleStart,
  titleEnd,
  'data-testid': testId = 'shelf-head',
}: ShelfHeadProps): JSX.Element {
  const place = phone ? reached : null
  // On a phone the search row stands under the places: they keep their own height, or the tab's rule lands on the field.
  const placesShown = Boolean(places) && placesOnPhone && !place
  const toolRowUnderPlaces = phone && tools != null && !toolsAtEnd
  const holdingRow = tools == null ? toolsPending : !phone && !toolsAtEnd
  const pathPlace = phone ? null : reached
  const titledAbove = place !== null || (!titleStart && !titleEnd && !action)
  const toolRowGap = placesShown && !phone ? 'mt-3' : titledAbove || (phone && placesShown) ? 'mt-4 max-md:mt-0' : 'mt-4'
  // Keyed, so tools handed up by the page mount into their held room and `arrives` there.
  const toolsKey = tools == null ? 'awaited' : 'shown'
  const row = toolsAtEnd ? (
    <div key={toolsKey} className="arrives ml-auto flex shrink-0 items-center">{tools}</div>
  ) : (
    <div key={toolsKey} className="arrives flex min-w-0 flex-1" data-testid="shelf-head-tools">
      {tools}
    </div>
  )
  return (
    <>
      <div data-titled-above={titledAbove ? '' : undefined} className={cn(SECTION_HEADER_CLASS, SECTION_CONTENT_WIDTH)} data-testid={testId}>
        <PageHeader
          title={
            place ? (
              <BreakableName text={place.title} />
            ) : (
              <span className="inline-flex min-w-0 items-center gap-2">
                {title}
                {count !== null && count > 0 && <CountPill className="arrives" data-testid="shelf-head-count" count={count} />}
              </span>
            )
          }
          titleClassName="line-clamp-2"
          titleTooltip={place ? [place.title, place.count].filter(Boolean).join(CLAUSE_JOIN) : undefined}
          crumb={phone ? undefined : crumb.length > 0 ? <CrumbSteps steps={crumb} /> : undefined}
          crumbClassName="max-md:hidden"
          titleStart={place ? undefined : titleStart}
          titleEnd={place ? undefined : titleEnd}
          titleOnPhone={!titledAbove}
          action={place ? undefined : action}
          actionInline
        />
        {place && <PhoneBarPlace place={place} />}
        {place && action && <PhoneBarActions>{action}</PhoneBarActions>}
        {phone && toolsAtEnd && tools && <PhoneBarActions>{tools}</PhoneBarActions>}
        {!phone && <SectionToolRow className="mt-6 h-9 phone:hidden">{row}</SectionToolRow>}
        {places && !phone && (
          <div
            className={cn('-mb-4 mt-4 min-w-0 phone:-mb-2', titledAbove && 'max-md:mt-0', !placesOnPhone && 'phone:hidden', holdingRow && 'phone:mb-3')}
            data-testid="shelf-head-places"
          >
            {places}
          </div>
        )}
        {places && phone && (
          <Arrival>
            {placesShown && (
              <div className={cn('min-w-0', !titledAbove && 'mt-4', toolRowUnderPlaces || holdingRow ? 'pb-3' : '-mb-2')} data-testid="shelf-head-places">
                {places}
              </div>
            )}
          </Arrival>
        )}
        {toolRowUnderPlaces && <SectionToolRow className={toolRowGap}>{row}</SectionToolRow>}
        {holdingRow && <div aria-hidden data-testid="shelf-head-tools-held" className={cn('hidden h-11 phone:block', toolRowGap)} />}
      </div>
      {pathPlace && (
        <div className={cn('shrink-0 px-4 md:px-8', SECTION_CONTENT_WIDTH)}>
          <SectionPlaceLine place={pathPlace} />
        </div>
      )}
    </>
  )
}

function CrumbSteps({ steps: [owner, ...rest] }: { steps: readonly string[] }): JSX.Element {
  return (
    <>
      <span className="max-w-[16rem] shrink-0 truncate" title={owner}>{owner}</span>
      {rest.map((step) => (
        <Fragment key={step}>
          <span aria-hidden>·</span>
          <span className="shrink-0">{step}</span>
        </Fragment>
      ))}
    </>
  )
}

function BreakableName({ text }: { text: string }): JSX.Element {
  const parts = text.split('_')
  return (
    <>
      <span aria-hidden>
        {parts.map((part, index) => (
          <span key={index}>
            {(index < parts.length - 1 ? `${part}_` : part).replaceAll('-', '-\u2060')}
            {index < parts.length - 1 && <wbr />}
          </span>
        ))}
      </span>
      <span className="sr-only">{text}</span>
    </>
  )
}
