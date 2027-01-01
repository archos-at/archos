import type { JSX } from 'react'
import * as React from 'react'

import { cn } from '@/lib/utils'

export interface PageHeaderProps extends Omit<React.HTMLAttributes<HTMLElement>, 'title'> {
  title: React.ReactNode
  subtitle?: React.ReactNode
  subtitleOnPhone?: boolean
  action?: React.ReactNode
  crumb?: React.ReactNode
  crumbClassName?: string
  titleStart?: React.ReactNode
  titleEnd?: React.ReactNode
  actionInline?: boolean
  titleClassName?: string
  titleTooltip?: string
  /** Under `[data-titled-above]`, whether a phone still shows this title: by default only one that says more than the page's name. */
  titleOnPhone?: boolean
}

const TITLE_ROW_CLASS =
  'flex min-w-0 flex-col items-stretch gap-3 phone:gap-2 sm:flex-row sm:items-end sm:justify-between sm:gap-4'

const TITLE_COLUMN_CLASS = 'min-w-0 sm:min-w-56'

/** As tall as any control yet only a title line in the row, so its middle is the title's and the title stays put. */
const ON_TITLE_LINE = 'sm:-my-2 sm:grid sm:min-h-11 sm:content-center'

/** Under `[data-titled-above]` a phone reads the title in the bar over the page or on the open tab. */
const TITLED_ABOVE = 'in-[[data-titled-above]]:max-md:sr-only'

export const PAGE_TITLE_CLASS = 'text-page-title font-medium phone:text-section'

export function PageHeader({
  title,
  subtitle,
  subtitleOnPhone = false,
  action,
  crumb,
  crumbClassName,
  titleStart,
  titleEnd,
  actionInline = false,
  titleClassName,
  titleTooltip,
  titleOnPhone = Boolean(crumb || titleStart),
  className,
  ...props
}: PageHeaderProps): JSX.Element {
  const onlyTitle = !titleOnPhone && !action && !titleEnd && !(subtitle && subtitleOnPhone)
  const heading = (
    <h1 className={cn('min-w-0 flex-1 text-balance', PAGE_TITLE_CLASS, titleClassName, !titleOnPhone && TITLED_ABOVE)} title={titleTooltip}>
      {title}
    </h1>
  )
  return (
    <header data-slot="page-header" className={cn('min-w-0', TITLE_ROW_CLASS, actionInline && 'flex-row items-center justify-between', className, onlyTitle && TITLED_ABOVE)} {...props}>
      <div className={TITLE_COLUMN_CLASS}>
        {/* On a phone the title is one compact line and the description is
            gone: the tab bar and the page already say where this is, and the
            sentence cost two lines of a 393px-wide screen on every tab. A
            ratchet in `page-header.spec.tsx` holds it. */}
        {crumb && (
          <p className={cn('text-meta text-muted-foreground mb-1 flex min-w-0 items-center gap-1', crumbClassName)} data-testid="page-header-crumb">
            {crumb}
          </p>
        )}
        {titleStart || titleEnd ? (
          <div className="flex min-w-0 items-start gap-2" data-slot="page-header-title-line">
            {titleStart && <div className="contents [&>*]:-my-2.5 [&>*]:shrink-0">{titleStart}</div>}
            {heading}
            {titleEnd && <div className="-my-2.5 flex shrink-0 items-center">{titleEnd}</div>}
          </div>
        ) : (
          heading
        )}
        {subtitle && (
          <p className={cn('mt-1 max-w-2xl text-pretty text-sm text-muted-foreground', !subtitleOnPhone && 'phone:hidden')}>{subtitle}</p>
        )}
      </div>
      {/* Inline, a 44px ⋯ hangs into the title's line height (-8px each side), so it costs the header no height. */}
      {action ? <div className={cn('min-w-0', actionInline ? '-my-2 shrink-0' : !subtitle && ON_TITLE_LINE)}>{action}</div> : null}
    </header>
  )
}
