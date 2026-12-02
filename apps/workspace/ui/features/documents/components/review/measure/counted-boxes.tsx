'use client'

import type { JSX } from 'react'
import { MeasureLine } from '@/components/ui/measure-mark'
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

export function CountedBoxes({ count, size }: { count: TapeCount; size: PageSize }): JSX.Element {
  return (
    <>
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible"
        data-testid="measure-counted"
        data-total={count.total}
      >
        {count.boxes.map(([x, y, w, h], index) => {
          const left = x * size.width - PAD_PX
          const top = y * size.height - PAD_PX
          const right = (x + w) * size.width + PAD_PX
          const bottom = (y + h) * size.height + PAD_PX
          return (
            <MeasureLine
              key={index}
              points={[
                [left, top],
                [right, top],
                [right, bottom],
                [left, bottom],
              ]}
              closed
              surface="paper"
            />
          )
        })}
      </svg>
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
