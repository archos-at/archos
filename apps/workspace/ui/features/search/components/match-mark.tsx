'use client'

import { Fragment, type JSX, type ReactNode } from 'react'

import { keepUnitsTogether } from '@/lib/text/keep-units'
import type { TextSegment } from '@/lib/text/term-segments'
import { cn } from '@/lib/utils'
import { useCompactRow } from './row-frame'

export function MatchMark({ children, testId }: { children: ReactNode; testId?: string }): JSX.Element {
  const compact = useCompactRow()
  return (
    <mark
      className={cn('font-medium text-foreground', compact ? 'bg-transparent' : 'rounded-[2px] bg-foreground/[0.08] [box-decoration-break:clone]')}
      data-testid={testId}
    >
      {children}
    </mark>
  )
}

/** A drawing's file name has no space: without these it is one word, and a phone cut it mid-letter. */
const breakingAfterUnderscores = (name: string): ReactNode =>
  name.split('_').map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <>_<wbr /></>}
      {part}
    </Fragment>
  ))

export function MatchedSegments({ segments, testId, keepUnits = true }: { segments: readonly TextSegment[]; testId: string; keepUnits?: boolean }): JSX.Element {
  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? (
          <MatchMark key={index} testId={testId}>
            {keepUnits ? segment.text : breakingAfterUnderscores(segment.text)}
          </MatchMark>
        ) : (
          <span key={index}>{keepUnits ? keepUnitsTogether(segment.text) : breakingAfterUnderscores(segment.text)}</span>
        )
      )}
    </>
  )
}
