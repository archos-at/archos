import type { Dispatch, RefObject, SetStateAction } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

import type { ContentTransform } from '../lib/content-transform'
import { anchoredTransform, clampZoom } from '../lib/pdf-zoom'
import { prefersReducedMotion } from '@/components/motion'
import { useZoomGestures, type ZoomCommit } from '../lib/use-zoom-gestures'
import {
  DETAIL_SETTLE_MS,
  RERASTER_DELAY_MS,
  pageShare,
  type ViewSignal,
  type ZoomAnchor,
} from '../components/pdf-document-view-helpers'

export interface PdfZoomArgs {
  scrollRef: RefObject<HTMLDivElement | null>
  contentRef: RefObject<HTMLDivElement | null>
  pageRefs: RefObject<Map<number, HTMLDivElement>>
  anchorRef: RefObject<ZoomAnchor | null>
  zoomRef: RefObject<number>
  maxZoomRef: RefObject<number>
  stackTransform: ContentTransform
  viewSignal: ViewSignal
  doc: PDFDocumentProxy | null
  zoom: number
  setZoom: Dispatch<SetStateAction<number>>
  maxZoom: number
  targetWidth: number
  frameWidth: number
}

interface Spot {
  x: number
  y: number
}

/** What stands in the middle of the frame, as a share of its page, and the frame's width when it did. */
interface HeldPlace {
  page: number
  fx: number
  fy: number
  atTop: boolean
  frameWidth: number
}

const pointOn = (page: HTMLElement, share: { fx: number; fy: number }): Spot => ({
  x: page.offsetLeft + share.fx * page.offsetWidth,
  y: page.offsetTop + share.fy * page.offsetHeight,
})

function scrollUnder(frameNode: HTMLElement, content: HTMLElement, point: Spot, at: Spot): void {
  const box = frameNode.getBoundingClientRect()
  const stack = content.getBoundingClientRect()
  frameNode.scrollTop = stack.top - box.top + frameNode.scrollTop + point.y - at.y
  frameNode.scrollLeft = stack.left - box.left + frameNode.scrollLeft + point.x - at.x
}

const centreOfFrame = (frameNode: HTMLElement): Spot => ({ x: frameNode.clientWidth / 2, y: frameNode.clientHeight / 2 })

function placeAtCentre(frameNode: HTMLElement, content: HTMLElement, pages: ReadonlyMap<number, HTMLElement>): HeldPlace | null {
  const box = frameNode.getBoundingClientRect()
  const stack = content.getBoundingClientRect()
  const centre = centreOfFrame(frameNode)
  const { page, fx, fy } = pageShare(pages, box.left + centre.x - stack.left, box.top + centre.y - stack.top)
  return page === null ? null : { page, fx, fy, atTop: frameNode.scrollTop <= 0, frameWidth: frameNode.clientWidth }
}

export function usePdfZoom({
  scrollRef,
  contentRef,
  pageRefs,
  anchorRef,
  zoomRef,
  maxZoomRef,
  stackTransform,
  viewSignal,
  doc,
  zoom,
  setZoom,
  maxZoom,
  targetWidth,
  frameWidth,
}: PdfZoomArgs) {
  const placeRef = useRef<HeldPlace | null>(null)
  const setContentNode = useCallback(
    (node: HTMLDivElement | null) => {
      contentRef.current = node
      stackTransform.attach(node)
    },
    [stackTransform],
  )

  const holdPlace = useCallback(() => {
    const frameNode = scrollRef.current
    const content = contentRef.current
    if (!frameNode || !content || stackTransform.active) return
    placeRef.current = placeAtCentre(frameNode, content, pageRefs.current)
  }, [stackTransform])

  const keepPlace = useCallback(() => {
    const frameNode = scrollRef.current
    const content = contentRef.current
    const place = placeRef.current
    const page = place && pageRefs.current.get(place.page)
    if (!frameNode || !content || !place || !page || stackTransform.active) return
    scrollUnder(frameNode, content, pointOn(page, place), centreOfFrame(frameNode))
    if (place.atTop) frameNode.scrollTop = 0
  }, [stackTransform])

  const applyAnchor = useCallback(() => {
    const anchor = anchorRef.current
    const frameNode = scrollRef.current
    const content = contentRef.current
    if (!anchor || !frameNode || !content) {
      stackTransform.release()
      return
    }
    anchorRef.current = null
    stackTransform.clear()
    const pageNode = anchor.page === null ? undefined : pageRefs.current.get(anchor.page)
    const point = pageNode
      ? pointOn(pageNode, anchor)
      : { x: anchor.contentX * anchor.ratio, y: anchor.contentY * anchor.ratio }
    scrollUnder(frameNode, content, point, anchor)
    holdPlace()
    const box = frameNode.getBoundingClientRect()
    const after = content.getBoundingClientRect()
    stackTransform.settle(
      anchoredTransform({
        scale: anchor.shown / zoomRef.current,
        point,
        origin: { x: after.left, y: after.top },
        at: { x: box.left + anchor.x, y: box.top + anchor.y },
      }),
      { animate: !prefersReducedMotion() },
    )
  }, [holdPlace, stackTransform])

  const commitZoom = useCallback(
    (commit: ZoomCommit) => {
      const frameNode = scrollRef.current
      const target = clampZoom(commit.target, maxZoomRef.current)
      const drawn = zoomRef.current
      if (frameNode) {
        const box = frameNode.getBoundingClientRect()
        const pending = anchorRef.current
        anchorRef.current = pending
          ? { ...pending, x: commit.clientX - box.left, y: commit.clientY - box.top, ratio: pending.ratio * (target / drawn) }
          : {
              x: commit.clientX - box.left,
              y: commit.clientY - box.top,
              ...pageShare(pageRefs.current, commit.contentX, commit.contentY),
              contentX: commit.contentX,
              contentY: commit.contentY,
              ratio: target / drawn,
              shown: commit.shown,
            }
      }
      if (Math.abs(target - drawn) < 1e-4) {
        applyAnchor()
        return
      }
      zoomRef.current = target
      setZoom(target)
    },
    [applyAnchor],
  )

  useLayoutEffect(() => {
    const zooming = anchorRef.current !== null
    if (!zooming) keepPlace()
    applyAnchor()
    if (!zooming) holdPlace()
  }, [targetWidth, frameWidth, applyAnchor, keepPlace, holdPlace])

  const zoomTo = useCallback(
    (next: number, clientX?: number, clientY?: number) => {
      const frameNode = scrollRef.current
      const content = contentRef.current
      if (!frameNode || !content) {
        zoomRef.current = clampZoom(next, maxZoomRef.current)
        setZoom(zoomRef.current)
        return
      }
      stackTransform.finish()
      const box = frameNode.getBoundingClientRect()
      const stack = content.getBoundingClientRect()
      const x = clientX ?? box.left + frameNode.clientWidth / 2
      const y = clientY ?? box.top + frameNode.clientHeight / 2
      commitZoom({
        target: next,
        shown: zoomRef.current,
        clientX: x,
        clientY: y,
        contentX: x - stack.left,
        contentY: y - stack.top,
      })
    },
    [commitZoom, stackTransform],
  )

  const fitAgain = useCallback(() => zoomTo(1), [zoomTo])

  useZoomGestures(scrollRef, {
    enabled: Boolean(doc),
    contentRef,
    transform: stackTransform,
    zoom,
    maxZoom,
    onCommit: commitZoom,
  })

  useEffect(() => {
    const frameNode = scrollRef.current
    if (!frameNode || !doc) return
    let timer: number | null = null
    const schedule = (): void => {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = null
        if (!stackTransform.active) viewSignal.emit()
      }, DETAIL_SETTLE_MS)
    }
    const moved = (): void => {
      // A scroll the browser made by clamping to a new width comes before the place is put back.
      const held = placeRef.current
      if (!held || held.frameWidth === frameNode.clientWidth) holdPlace()
      schedule()
    }
    frameNode.addEventListener('scroll', moved, { passive: true })
    const stopRest = stackTransform.onRest(moved)
    return () => {
      placeRef.current = null
      if (timer !== null) window.clearTimeout(timer)
      frameNode.removeEventListener('scroll', moved)
      stopRest()
    }
  }, [doc, holdPlace, stackTransform, viewSignal])

  useEffect(() => {
    if (!doc || targetWidth <= 0) return
    const timer = window.setTimeout(() => {
      if (!stackTransform.active) viewSignal.emit()
    }, DETAIL_SETTLE_MS + RERASTER_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [doc, targetWidth, stackTransform, viewSignal])

  return { setContentNode, zoomTo, fitAgain }
}
