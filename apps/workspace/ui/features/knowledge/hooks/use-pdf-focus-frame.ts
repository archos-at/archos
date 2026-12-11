import type { Dispatch, RefObject, SetStateAction } from 'react'
import { useEffect, useRef } from 'react'

import type { PdfDocumentViewProps } from '../components/pdf-document-view-props'
import { centreOn, MAX_FRAMES, regionZoom, SETTLE_FRAMES } from './use-pdf-region-frame'

export function usePdfFocusFrame(args: {
  focus: PdfDocumentViewProps['focus']
  ready: boolean
  scrollRef: RefObject<HTMLDivElement | null>
  pageRefs: RefObject<Map<number, HTMLDivElement>>
  zoomRef: RefObject<number>
  maxZoomRef: RefObject<number>
  setZoom: Dispatch<SetStateAction<number>>
}): void {
  const latest = useRef(args)
  latest.current = args
  const raf = useRef(0)
  useEffect(() => () => cancelAnimationFrame(raf.current), [])
  const key = args.focus?.box ? `${args.focus.key}` : null
  const { ready } = args
  useEffect(() => {
    const { focus, scrollRef, pageRefs, zoomRef, maxZoomRef, setZoom } = latest.current
    const frameNode = scrollRef.current
    const box = focus?.box
    if (!key || !ready || !focus || !box || !frameNode) return
    const pageNode = pageRefs.current.get(focus.page)
    if (!pageNode || pageNode.offsetWidth <= 0 || frameNode.clientWidth <= 0) return
    const target = regionZoom({
      box,
      page: { width: pageNode.offsetWidth, height: pageNode.offsetHeight },
      frame: { width: frameNode.clientWidth, height: frameNode.clientHeight },
      zoom: zoomRef.current,
      maxZoom: maxZoomRef.current,
    })
    zoomRef.current = target
    setZoom(target)
    cancelAnimationFrame(raf.current)
    let frames = 0
    let still = 0
    let width = -1
    const settle = (): void => {
      const node = pageRefs.current.get(focus.page)
      if (!node) return
      centreOn(frameNode, node, box)
      still = node.offsetWidth === width ? still + 1 : 0
      width = node.offsetWidth
      frames += 1
      if (still < SETTLE_FRAMES && frames < MAX_FRAMES) raf.current = requestAnimationFrame(settle)
    }
    raf.current = requestAnimationFrame(settle)
  }, [key, ready])
}
