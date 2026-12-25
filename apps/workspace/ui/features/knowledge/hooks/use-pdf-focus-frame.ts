import type { Dispatch, RefObject, SetStateAction } from 'react'
import { useEffect, useRef } from 'react'

import type { PdfDocumentViewProps } from '../components/pdf-document-view-props'
import { prefersReducedMotion } from '@/components/motion/reduced-motion'
import type { ContentTransform, StackTransform } from '../lib/content-transform'
import { centreOn, MAX_FRAMES, regionZoom, SETTLE_FRAMES } from './use-pdf-region-frame'

type Place = Pick<DOMRect, 'left' | 'top' | 'width'>

const WIDTH_TOLERANCE_PX = 2

/** The stack's transform at which the sheet, already standing at `to`, is seen where it stood at `from`. */
export function travelFrom(from: Place, to: Place, stack: Pick<DOMRect, 'left' | 'top'>): StackTransform {
  const scale = to.width > 0 ? from.width / to.width : 1
  return { scale, x: from.left - stack.left - scale * (to.left - stack.left), y: from.top - stack.top - scale * (to.top - stack.top) }
}

export function usePdfFocusFrame(args: {
  focus: PdfDocumentViewProps['focus']
  ready: boolean
  scrollRef: RefObject<HTMLDivElement | null>
  pageRefs: RefObject<Map<number, HTMLDivElement>>
  zoomRef: RefObject<number>
  maxZoomRef: RefObject<number>
  setZoom: Dispatch<SetStateAction<number>>
  /** Moves the view to the box as one glide; without it the view jumps there. */
  glide?: { transform: ContentTransform; stackRef: RefObject<HTMLElement | null> }
  /** Pixels of the stage's foot a host's sheet covers: the box is framed in the band above it, again when a sheet rises over it. */
  foot?: number
}): void {
  const latest = useRef(args)
  latest.current = args
  const raf = useRef(0)
  const framed = useRef<string | null>(null)
  const key = args.focus?.box ? `${args.focus.key}` : null
  const { ready } = args
  const footed = (args.foot ?? 0) > 0
  useEffect(() => {
    const { focus, scrollRef, pageRefs, zoomRef, maxZoomRef, setZoom } = latest.current
    const foot = (): number => latest.current.foot ?? 0
    const frameNode = scrollRef.current
    const box = focus?.box
    if (!key || !ready || !focus || !box || !frameNode || (!footed && framed.current === key)) return
    const pageNode = pageRefs.current.get(focus.page)
    if (!pageNode || pageNode.offsetWidth <= 0 || frameNode.clientWidth <= 0) return
    const target = regionZoom({
      box,
      page: { width: pageNode.offsetWidth, height: pageNode.offsetHeight },
      frame: { width: frameNode.clientWidth, height: Math.max(1, frameNode.clientHeight - foot()) },
      zoom: zoomRef.current,
      maxZoom: maxZoomRef.current,
      shrinkToFit: true,
      fill: focus.fill,
    })
    framed.current = key
    const { glide } = latest.current
    const from = pageNode.getBoundingClientRect()
    glide?.transform.finish()
    const arrives = Math.round((pageNode.offsetWidth * target) / zoomRef.current)
    const glides = glide !== undefined && !footed && !prefersReducedMotion()
    zoomRef.current = target
    setZoom(target)
    let frames = 0
    let still = 0
    let width = -1
    const settle = (): void => {
      const node = pageRefs.current.get(focus.page)
      if (!node) return
      frames += 1
      const stack = glides ? glide.stackRef.current : null
      const hasArrived = Math.abs(node.offsetWidth - arrives) <= WIDTH_TOLERANCE_PX
      if (stack && !hasArrived && frames < MAX_FRAMES) {
        raf.current = requestAnimationFrame(settle)
        return
      }
      centreOn(frameNode, node, box, foot())
      if (stack && glide && hasArrived) {
        glide.transform.settle(travelFrom(from, node.getBoundingClientRect(), stack.getBoundingClientRect()), { animate: true, travel: true })
        return
      }
      still = node.offsetWidth === width ? still + 1 : 0
      width = node.offsetWidth
      if (still < SETTLE_FRAMES && frames < MAX_FRAMES) raf.current = requestAnimationFrame(settle)
    }
    raf.current = requestAnimationFrame(settle)
    return () => cancelAnimationFrame(raf.current)
  }, [key, ready, footed])
}
