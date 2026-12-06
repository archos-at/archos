'use client'

import type { JSX } from 'react'
import { regionToPixels } from './lib/regions'
import type { PageSize } from './types'

export interface MarkBox {
  x: number
  y: number
  w: number
  h: number
}

export interface MarkPlaces {
  number: number
  older: MarkBox
  newer: MarkBox | null
  labels: { older: string; newer: string }
}

const PIN = 0.012

const visible = (box: MarkBox): MarkBox =>
  box.w > 0 && box.h > 0 ? box : { x: box.x - PIN / 2, y: box.y - PIN / 2, w: PIN, h: PIN }

export function MarkPlace({ box, size, label, side }: { box: MarkBox; size: PageSize; label: string; side: 'older' | 'newer' }): JSX.Element {
  const pixels = regionToPixels(visible(box), size)
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="compare-mark-place"
      data-side={side}
      className="pointer-events-none absolute z-[4] rounded-control border-2 border-dashed border-[var(--compare-paper-ink)] shadow-[0_0_0_2px_var(--compare-paper)]"
      style={{ left: pixels.left, top: pixels.top, width: pixels.width, height: pixels.height }}
    />
  )
}
