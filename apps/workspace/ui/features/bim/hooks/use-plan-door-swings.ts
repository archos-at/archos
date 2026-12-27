'use client'

import { useEffect, useState } from 'react'
import type { Line2D } from '@ifc-lite/drawing-2d'

import { capturePosthogException } from '@/lib/analytics/posthog'

import type { RendererLike } from '../components/ifc-viewer-canvas-helpers'
import { drawDoorSwings } from '../lib/plan-drawing'
import type { PlanOpenings } from '../lib/plan-openings'

const SETTLE_MS = 150
const NONE: readonly Line2D[] = []

/** The leaf and swing lines of the doors the Grundriss cuts, in plan coordinates, drawn again once the cut settles. */
export function usePlanDoorSwings({
  rendererRef,
  openingsRef,
  ready,
  cutMetres,
  hidden,
  isolated,
}: {
  rendererRef: { current: RendererLike | null }
  openingsRef: { current: PlanOpenings | null }
  ready: boolean
  cutMetres: number | null
  hidden: ReadonlySet<number> | null | undefined
  isolated: ReadonlySet<number> | null | undefined
}): readonly Line2D[] {
  const [lines, setLines] = useState<{ cut: number; lines: readonly Line2D[] } | null>(null)
  useEffect(() => {
    const renderer = rendererRef.current
    if (!renderer || !ready || cutMetres === null) return
    let alive = true
    const timer = setTimeout(() => {
      drawDoorSwings(renderer, cutMetres, { hidden, isolated }, openingsRef.current).then(
        (drawn) => alive && setLines({ cut: cutMetres, lines: drawn }),
        (error: unknown) => capturePosthogException(error, { source: 'ifc-viewer-plan-doors' })
      )
    }, SETTLE_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [rendererRef, openingsRef, ready, cutMetres, hidden, isolated])
  return lines && lines.cut === cutMetres ? lines.lines : NONE
}
