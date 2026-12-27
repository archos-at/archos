'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { BARE_SHEET, type SheetInk } from '@/components/place-marks'
import { imageSource, loadImage, overlayPictureInks, overlaySource, useInkUnder, inksWhereNoLabelBelongs, type PageSize, type PageSource } from '@/features/documents/revision-overlay'
import type { CompareAlignment } from '@/lib/documents/revision-compare-types'
import { cn } from '@/lib/utils'
import type { Sheets } from './plan-stage'

interface Overlay {
  source: PageSource
  weighed: PageSource
  size: PageSize
}

const NOTHING: PageSource = { pageCount: 0, pageSize: async () => ({ width: 0, height: 0 }), render: () => ({ promise: Promise.resolve(), cancel: () => {} }), destroy: () => {} }

/** The part of a drawing that lies on the newer sheet, which is what the changes are placed on. */
const within = ({ width, height }: PageSize, source: PageSource): PageSource => ({
  ...source,
  render: (page, canvas, options) => source.render(page, canvas, { ...options, region: { x: 0, y: 0, width: width * options.scale, height: height * options.scale } }),
})

const overlayOf = async (sheets: Sheets, alignment: CompareAlignment | null): Promise<Overlay> => {
  const [older, newer] = await Promise.all(
    [sheets.older, sheets.newer].map(async (src) => {
      const source = imageSource(await loadImage(src))
      return { source, size: await source.pageSize(1) }
    }),
  )
  const drawnWith = (inks: typeof inksWhereNoLabelBelongs) => within(newer.size, overlaySource(older, newer, alignment, [], inks))
  return { source: drawnWith(overlayPictureInks), weighed: drawnWith(inksWhereNoLabelBelongs), size: newer.size }
}

/** Both sheets as one drawing, and where on it a dot covers least. Without it (`failed`) the newer sheet stands alone. */
export function useChangesOverlay(sheets: Sheets, alignment: CompareAlignment | null): { overlay: Overlay | null; ink: SheetInk; settled: boolean } {
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    overlayOf(sheets, alignment).then(
      (made) => current && setOverlay(made),
      () => current && setFailed(true),
    )
    return () => {
      current = false
    }
  }, [sheets, alignment])
  const { ink, read } = useInkUnder(overlay?.weighed ?? NOTHING, 1, overlay?.size.width ?? 0, '', overlay !== null)
  return { overlay, ink: read ? ink : BARE_SHEET, settled: read || failed }
}

/** What is new and what is gone in colour, the rest in grey. A sharper drawing takes the place of the one before it once it is there. */
export function ChangesOverlay({ overlay, shown, onDrawn }: { overlay: Overlay | null; shown: boolean; onDrawn: () => void }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    if (!overlay) return
    const fresh = document.createElement('canvas')
    const render = overlay.source.render(1, fresh, { scale: 1, pixelRatio: 1 })
    let current = true
    render.promise
      .then(() => {
        const target = canvas.current
        if (!current || !target || fresh.width === 0) return
        target.width = fresh.width
        target.height = fresh.height
        target.getContext('2d')?.drawImage(fresh, 0, 0)
        setDrawn(true)
      })
      .catch(() => {})
      .finally(() => {
        fresh.width = 0
        if (current) onDrawn()
      })
    return () => {
      current = false
      render.cancel()
    }
  }, [overlay, onDrawn])
  return <canvas ref={canvas} aria-hidden data-testid="plan-stage-overlay" className={cn('absolute inset-0 size-full transition-opacity duration-deliberate ease-out motion-reduce:transition-none', !(drawn && shown) && 'opacity-0')} />
}
