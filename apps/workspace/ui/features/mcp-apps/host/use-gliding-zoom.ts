'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { animate } from 'motion/react'
import { motionTravel, prefersReducedMotion } from '@/components/motion'
import { WHOLE_SHEET, zoomBetween, type Zoom } from './zoom'

export interface GlidingZoom {
  zoom: Zoom
  /** Under the hand, at once. */
  jump: (zoom: Zoom) => void
  /** As the answer to a press, on the way everything else on a plan travels. */
  glide: (zoom: Zoom) => void
}

/** One zoom that is drawn anew at every step of its way, so what stands on the sheet at a fixed size never leaves its place. */
export function useGlidingZoom(): GlidingZoom {
  const [zoom, setZoom] = useState(WHOLE_SHEET)
  const drawn = useRef(zoom)
  const running = useRef<{ stop: () => void } | null>(null)
  const draw = useCallback((next: Zoom) => {
    drawn.current = next
    setZoom(next)
  }, [])
  const jump = useCallback(
    (next: Zoom) => {
      running.current?.stop()
      draw(next)
    },
    [draw],
  )
  const glide = useCallback(
    (next: Zoom) => {
      if (prefersReducedMotion()) return jump(next)
      running.current?.stop()
      const from = drawn.current
      running.current = animate(0, 1, { ...motionTravel, onUpdate: (share) => draw(zoomBetween(from, next, share)), onComplete: () => draw(next) })
    },
    [draw, jump],
  )
  useEffect(() => () => running.current?.stop(), [])
  return { zoom, jump, glide }
}
