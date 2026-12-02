'use client'

import type { JSX } from 'react'
import { box } from '../../../lib/review-overlay-geometry'
import type { Finding } from '../../../lib/room-schedule-findings'

const MARGIN = 0.006

export function StampHighlight({
  page,
  documentId,
  finding,
}: {
  page: number
  documentId: string
  finding: Finding | null
}): JSX.Element | null {
  const plan = finding?.plan
  if (!plan || plan.page !== page || plan.source !== documentId) return null
  const [x, y, w, h] = plan.box
  const left = Math.max(0, x - MARGIN)
  const top = Math.max(0, y - MARGIN)
  return (
    <span
      aria-hidden
      data-testid="room-schedule-highlight"
      className="pointer-events-none absolute z-20 rounded-[3px] border-2 border-dashed border-(--paper-ink) bg-[color-mix(in_oklch,var(--paper-ink)_8%,transparent)] motion-safe:animate-in motion-safe:fade-in"
      style={box(left, top, Math.min(1 - left, w + 2 * MARGIN), Math.min(1 - top, h + 2 * MARGIN))}
    />
  )
}
