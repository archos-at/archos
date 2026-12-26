import type { Dispatch, RefObject, SetStateAction } from 'react'
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react'

import { prefersReducedMotion } from '@/components/motion'
import type { ContentTransform } from '../lib/content-transform'
import { anchoredTransform } from '../lib/pdf-zoom'

export interface PdfGlideArgs {
  contentRef: RefObject<HTMLElement | null>
  pageRefs: RefObject<Map<number, HTMLDivElement>>
  zoomRef: RefObject<number>
  setZoom: Dispatch<SetStateAction<number>>
  stackTransform: ContentTransform
  targetWidth: number
}

export interface Glide {
  page: number
  zoom: number
  /** Scrolls to where the view ends, once the page has its new size. */
  land: () => void
  animate: boolean
}

export interface PdfGlide {
  start: (glide: Glide) => void
}

/** One movement from the view on screen to another, zoom and scroll together, taken over mid-way by the next one. */
export function usePdfGlide({ contentRef, pageRefs, zoomRef, setZoom, stackTransform, targetWidth }: PdfGlideArgs): PdfGlide {
  const pending = useRef<{ glide: Glide; from: DOMRect } | null>(null)

  const arrive = useCallback(() => {
    const started = pending.current
    const content = contentRef.current
    const page = started && pageRefs.current.get(started.glide.page)
    pending.current = null
    if (!started || !page || !content) return
    const { glide, from } = started
    stackTransform.clear()
    glide.land()
    const stack = content.getBoundingClientRect()
    const to = page.getBoundingClientRect()
    if (to.width <= 0) return
    stackTransform.settle(
      anchoredTransform({
        scale: from.width / to.width,
        point: { x: to.left - stack.left, y: to.top - stack.top },
        origin: { x: stack.left, y: stack.top },
        at: { x: from.left, y: from.top },
      }),
      { animate: glide.animate && !prefersReducedMotion(), travels: true },
    )
  }, [contentRef, pageRefs, stackTransform])

  const start = useCallback(
    (glide: Glide) => {
      const page = pageRefs.current.get(glide.page)
      if (!page) return
      stackTransform.hold()
      pending.current = { glide, from: page.getBoundingClientRect() }
      if (Math.abs(glide.zoom - zoomRef.current) < 1e-4) return arrive()
      zoomRef.current = glide.zoom
      setZoom(glide.zoom)
    },
    [arrive, pageRefs, zoomRef, setZoom, stackTransform],
  )

  useLayoutEffect(arrive, [targetWidth, arrive])

  return useMemo(() => ({ start }), [start])
}
