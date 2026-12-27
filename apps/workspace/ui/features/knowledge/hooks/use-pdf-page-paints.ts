import { useCallback, useEffect, useRef } from 'react'

import type { PagePaint } from '../components/pdf-document-view-props'

export interface CanvasPaint {
  layer: 'base' | 'detail'
  page: number
  ms: number
  operators: number
  pixels: number
}

export interface OperatorTally {
  operators: number
}

export const DETAIL_SAMPLE = 0.1

export const paintClock = (): number => (typeof performance === 'undefined' ? Date.now() : performance.now())

export const countingOperators =
  (tally: OperatorTally, runs: (index: number) => boolean = () => true) =>
  (index: number): boolean => {
    if (index >= tally.operators) tally.operators = index + 1
    return runs(index)
  }

interface PagePaintsArgs {
  src: string
  attempt: number
  password: string | null
  onPainted?: (paint: PagePaint) => void
}

export function usePdfPagePaints({ src, attempt, password, onPainted }: PagePaintsArgs): ((paint: CanvasPaint) => void) | undefined {
  const askedAt = useRef(paintClock())
  const firstSent = useRef(false)
  const detailSent = useRef(false)
  const report = useRef(onPainted)
  report.current = onPainted

  useEffect(() => {
    askedAt.current = paintClock()
    firstSent.current = false
    detailSent.current = Math.random() < DETAIL_SAMPLE
  }, [src, attempt, password])

  const onPaint = useCallback((paint: CanvasPaint) => {
    const send = report.current
    if (!send) return
    const megapixels = Math.round(paint.pixels / 1e5) / 10
    if (paint.layer === 'detail') {
      if (!detailSent.current) return
      send({ phase: 'detail', page: paint.page, ms: Math.round(paint.ms), operators: paint.operators, megapixels, sampled: DETAIL_SAMPLE })
      return
    }
    if (firstSent.current) return
    firstSent.current = true
    send({ phase: 'first', page: paint.page, ms: Math.round(paintClock() - askedAt.current), operators: paint.operators, megapixels, sampled: 1 })
  }, [])

  return onPainted ? onPaint : undefined
}
