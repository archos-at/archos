import type { RefObject } from 'react'
import { useEffect, useRef } from 'react'

import type { PdfDocumentViewProps } from '../components/pdf-document-view-props'
import type { PdfGlide } from './use-pdf-glide'
import { centreOn, MAX_FRAMES, regionZoom, SETTLE_FRAMES } from './use-pdf-region-frame'

const SHOWN_FOR_MS = 300
const STILL_WITHIN_PX = 2

interface View {
  zoom: number
  left: number
  top: number
}

export function usePdfFocusFrame(args: {
  focus: PdfDocumentViewProps['focus']
  ready: boolean
  scrollRef: RefObject<HTMLDivElement | null>
  pageRefs: RefObject<Map<number, HTMLDivElement>>
  zoomRef: RefObject<number>
  maxZoomRef: RefObject<number>
  glide: PdfGlide
  /** Pixels of the stage's foot a host's sheet covers: the box is framed in the band above it, again when a sheet rises over it. */
  foot?: number
}): void {
  const latest = useRef(args)
  latest.current = args
  const raf = useRef(0)
  const framed = useRef<string | null>(null)
  const readySince = useRef<number | null>(null)
  const trip = useRef<{ home: View; there: View | null } | null>(null)
  const { ready } = args
  const footed = (args.foot ?? 0) > 0
  const key = args.focus && (args.focus.box || args.focus.back) ? `${args.focus.key}` : null
  useEffect(() => {
    if (ready) readySince.current ??= performance.now()
  }, [ready])
  useEffect(() => {
    const { focus, scrollRef, pageRefs, zoomRef, maxZoomRef, glide } = latest.current
    const foot = (): number => latest.current.foot ?? 0
    const frameNode = scrollRef.current
    if (!key || !ready || !focus || !frameNode || (!footed && framed.current === key)) return
    const pageNode = pageRefs.current.get(focus.page)
    if (!pageNode || pageNode.offsetWidth <= 0 || frameNode.clientWidth <= 0) return
    const here: View = { zoom: zoomRef.current, left: frameNode.scrollLeft, top: frameNode.scrollTop }
    const there = trip.current?.there
    const moved =
      !there ||
      Math.abs(there.zoom - here.zoom) > 1e-4 ||
      Math.abs(there.left - here.left) > STILL_WITHIN_PX ||
      Math.abs(there.top - here.top) > STILL_WITHIN_PX
    const animate = performance.now() - (readySince.current ?? performance.now()) > SHOWN_FOR_MS
    const again = framed.current === key
    framed.current = key
    if (focus.back) {
      const home = moved || focus.back === 'stay' ? null : trip.current?.home
      trip.current = null
      if (home) glide.start({ page: focus.page, zoom: home.zoom, animate, land: () => frameNode.scrollTo({ left: home.left, top: home.top }) })
      return
    }
    const { box } = focus
    if (!box) return
    const journey = { home: moved && !again ? here : (trip.current?.home ?? here), there: null as View | null }
    trip.current = journey
    const room = Math.max(1, frameNode.clientHeight - foot())
    const zoom = focus.whole ? Math.min(1, (room * zoomRef.current) / pageNode.offsetHeight) : regionZoom({
      box,
      page: { width: pageNode.offsetWidth, height: pageNode.offsetHeight },
      frame: { width: frameNode.clientWidth, height: room },
      zoom: zoomRef.current,
      maxZoom: maxZoomRef.current,
      shrinkToFit: true,
      fill: focus.fill,
      alone: focus.alone,
    })
    let width = -1
    const land = (): void => {
      const node = pageRefs.current.get(focus.page)
      if (!node) return
      centreOn(frameNode, node, box, foot())
      width = node.offsetWidth
      journey.there = { zoom, left: frameNode.scrollLeft, top: frameNode.scrollTop }
    }
    glide.start({ page: focus.page, zoom, land, animate })
    let frames = 0
    let still = 0
    const settle = (): void => {
      const node = pageRefs.current.get(focus.page)
      if (!node) return
      if (node.offsetWidth === width) still += 1
      else if (width >= 0) {
        still = 0
        glide.start({ page: focus.page, zoom: zoomRef.current, land, animate: false })
      }
      frames += 1
      if (still < SETTLE_FRAMES && frames < MAX_FRAMES) raf.current = requestAnimationFrame(settle)
    }
    raf.current = requestAnimationFrame(settle)
    return () => cancelAnimationFrame(raf.current)
  }, [key, ready, footed])
}
