'use client'

import { useEffect, useMemo, useState } from 'react'
import { inkSums, sheetInk, type InkSums, type SheetInk } from '@/components/place-marks'
import type { PageSource } from './types'

const SAMPLE_WIDTH = 1000

interface Sample {
  page: number
  view: string
  sums: InkSums | null
}

/** Reads the sheet once, small, so a dot can be laid where nothing is drawn. Until the first reading of a page in a view, nothing is `read`. */
export function useInkUnder(source: PageSource, page: number, pageWidth: number, view: string, wanted: boolean): { ink: SheetInk; read: boolean } {
  const [sample, setSample] = useState<Sample | null>(null)
  const width = Math.round(pageWidth)

  useEffect(() => {
    if (!wanted || width <= 0) return
    let cancelled = false
    const canvas = document.createElement('canvas')
    const render = source.render(page, canvas, { scale: SAMPLE_WIDTH / width, pixelRatio: 1 })
    render.promise
      .then(() => {
        if (cancelled) return
        const context = canvas.width === 0 ? null : canvas.getContext('2d')
        setSample({ page, view, sums: context ? inkSums(context.getImageData(0, 0, canvas.width, canvas.height)) : null })
      })
      .catch(() => {
        if (!cancelled) setSample({ page, view, sums: null })
      })
      .finally(() => {
        canvas.width = 0
        canvas.height = 0
      })
    return () => {
      cancelled = true
      render.cancel()
    }
  }, [source, page, view, width, wanted])

  const read = sample !== null && sample.page === page && sample.view === view
  const sums = read ? sample.sums : null
  const ink = useMemo(() => sheetInk(sums), [sums])
  return { ink, read }
}
