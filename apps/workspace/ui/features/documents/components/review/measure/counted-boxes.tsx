'use client'

import type { JSX } from 'react'
import { MeasureLine } from '@/components/ui/measure-mark'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { measureLabelClass } from '@/components/ui/measure-mark-recipe'
import type { PagePoint } from '@/lib/annotations/measure-shapes'
import type { TapeCount } from '@/lib/drawing-tape/wire'
import { cn } from '@/lib/utils'
import type { PageSize } from '../../../hooks/use-sheet-tape'

export const corners = (a: PagePoint, b: PagePoint): PagePoint[] => [
  [a[0], a[1]],
  [b[0], a[1]],
  [b[0], b[1]],
  [a[0], b[1]],
]

const PAD_PX = 3

const outline = ([x, y, w, h]: TapeCount['example'], size: PageSize): PagePoint[] => {
  const left = x * size.width - PAD_PX
  const top = y * size.height - PAD_PX
  const right = (x + w) * size.width + PAD_PX
  const bottom = (y + h) * size.height + PAD_PX
  return [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ]
}

export function CountedBoxes({ count, size }: { count: TapeCount; size: PageSize }): JSX.Element {
  const t = useTranslations(filesCopy)
  const [exampleX, exampleY] = count.example
  return (
    <>
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible"
        data-testid="measure-counted"
        data-total={count.total}
      >
        <MeasureLine
          points={outline(count.example, size)}
          closed
          placing
          surface="paper"
          data-testid="measure-counted-example"
        />
        {count.boxes.map((box, index) => (
          <MeasureLine key={index} points={outline(box, size)} closed surface="paper" />
        ))}
      </svg>
      <span
        aria-hidden
        data-testid="measure-counted-example-label"
        className={cn(measureLabelClass('paper'), 'pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full')}
        style={{ left: exampleX * size.width, top: exampleY * size.height - PAD_PX }}
      >
        {t('review.measure.count.example')}
      </span>
      {count.boxes.map(([x, y], index) => (
        <span
          key={index}
          aria-hidden
          data-testid="measure-counted-number"
          className={cn(measureLabelClass('paper'), 'pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full')}
          style={{ left: x * size.width, top: y * size.height - PAD_PX }}
        >
          {index + 1}
        </span>
      ))}
    </>
  )
}
