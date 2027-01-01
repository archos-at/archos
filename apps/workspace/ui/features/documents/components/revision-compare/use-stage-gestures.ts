'use client'

import type { RefObject } from 'react'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { clampZoom } from './lib/pages'

export const FRAME_ATTRIBUTE = 'data-compare-frame'

/** The point of the paper, as shares of it, that has to lie at a place on screen after the next zoom. */
interface Anchor {
  frame: HTMLElement
  clientX: number
  clientY: number
  shareX: number
  shareY: number
}

interface Pan {
  frame: HTMLElement
  pointerId: number
  x: number
  y: number
  left: number
  top: number
}

const WHEEL_SENSITIVITY = 0.002
const MAX_WHEEL_DELTA = 100
const GLIDE_MS = 240
const WHEEL_BUTTON = 1

const frameOf = (target: EventTarget | null): HTMLElement | null =>
  target instanceof Element ? target.closest<HTMLElement>(`[${FRAME_ATTRIBUTE}]`) : null

const paperOf = (frame: HTMLElement): HTMLElement => frame.querySelector<HTMLElement>('[data-compare-paper]') ?? frame

const share = (at: number, start: number, length: number): number => (length > 0 ? Math.min(Math.max((at - start) / length, 0), 1) : 0)

const middle = (box: DOMRect): { x: number; y: number } => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 })

const shareOf = (frame: HTMLElement, at: { x: number; y: number }): { x: number; y: number } => {
  const paper = paperOf(frame).getBoundingClientRect()
  return { x: share(at.x, paper.left, paper.width), y: share(at.y, paper.top, paper.height) }
}

const lookingAt = (frame: HTMLElement): { x: number; y: number } => shareOf(frame, middle(frame.getBoundingClientRect()))

const framesIn = (stage: HTMLElement | null): HTMLElement[] => [...(stage?.querySelectorAll<HTMLElement>(`[${FRAME_ATTRIBUTE}]`) ?? [])]

const scrollOnto = ({ frame, clientX, clientY, shareX, shareY }: Anchor): void => {
  const paper = paperOf(frame).getBoundingClientRect()
  frame.scrollLeft += paper.left + shareX * paper.width - clientX
  frame.scrollTop += paper.top + shareY * paper.height - clientY
}

const onControl = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('button, a, input, [role="slider"]') !== null

const overflows = (frame: HTMLElement): boolean =>
  frame.scrollWidth > frame.clientWidth || frame.scrollHeight > frame.clientHeight

export function useStageGestures(
  stageRef: RefObject<HTMLElement | null>,
  options: { enabled: boolean; view: string; zoom: number; scale: number; still: boolean; onZoom: (zoom: number) => void; onPaper: () => void },
): { glideTo: (zoom: number, focus?: string) => void; keep: (focus: string) => void } {
  const { enabled, view, zoom, scale, still, onZoom, onPaper } = options
  const zoomRef = useRef(zoom)
  const onZoomRef = useRef(onZoom)
  const onPaperRef = useRef(onPaper)
  const looking = useRef({ x: 0.5, y: 0.5 })
  const anchor = useRef<Anchor | null>(null)
  const glide = useRef<number | null>(null)
  const stopGlide = useCallback((): void => {
    if (glide.current !== null) cancelAnimationFrame(glide.current)
    glide.current = null
  }, [])
  useEffect(() => stopGlide, [stopGlide])

  useLayoutEffect(() => {
    zoomRef.current = zoom
    onZoomRef.current = onZoom
    onPaperRef.current = onPaper
  }, [zoom, onZoom, onPaper])

  useLayoutEffect(() => {
    const pending = anchor.current
    anchor.current = null
    if (pending?.frame.isConnected) {
      scrollOnto(pending)
      looking.current = lookingAt(pending.frame)
      return
    }
    for (const frame of framesIn(stageRef.current)) {
      const centre = middle(frame.getBoundingClientRect())
      scrollOnto({ frame, clientX: centre.x, clientY: centre.y, shareX: looking.current.x, shareY: looking.current.y })
    }
  }, [scale, view, stageRef])

  const keep = useCallback(
    (focus: string): void => {
      const held = stageRef.current?.querySelector<HTMLElement>(focus)
      const frame = frameOf(held ?? null)
      if (!held || !frame) return
      looking.current = shareOf(frame, middle(held.getBoundingClientRect()))
    },
    [stageRef],
  )

  const zoomTo = useCallback((target: number, at: { x: number; y: number }, frame: HTMLElement | null): void => {
    stopGlide()
    const next = clampZoom(target)
    if (Math.abs(next - zoomRef.current) < 1e-4) return
    if (frame) {
      const paper = paperOf(frame).getBoundingClientRect()
      anchor.current = {
        frame,
        clientX: at.x,
        clientY: at.y,
        shareX: share(at.x, paper.left, paper.width),
        shareY: share(at.y, paper.top, paper.height),
      }
    }
    zoomRef.current = next
    onZoomRef.current(next)
  }, [stopGlide])

  /** The buttons' zoom: the sheet grows out of the middle of the view, or carries the focused place there. */
  const glideTo = useCallback(
    (target: number, focus?: string): void => {
      stopGlide()
      const held = focus ? stageRef.current?.querySelector<HTMLElement>(focus) : null
      const frame = frameOf(held ?? null) ?? stageRef.current?.querySelector<HTMLElement>(`[${FRAME_ATTRIBUTE}]`) ?? null
      const [from, to] = [zoomRef.current, clampZoom(target)]
      if (Math.abs(to - from) < 1e-4) return
      if (!frame) return onZoomRef.current(to)
      const centre = middle(frame.getBoundingClientRect())
      const start = held ? middle(held.getBoundingClientRect()) : centre
      const paper = paperOf(frame).getBoundingClientRect()
      const [shareX, shareY] = [share(start.x, paper.left, paper.width), share(start.y, paper.top, paper.height)]
      const draw = (progress: number): void => {
        const eased = 1 - (1 - progress) ** 3
        anchor.current = {
          frame,
          clientX: start.x + (centre.x - start.x) * eased,
          clientY: start.y + (centre.y - start.y) * eased,
          shareX,
          shareY,
        }
        onZoomRef.current(progress < 1 ? from * (to / from) ** eased : to)
      }
      if (still) return draw(1)
      const began = performance.now()
      const step = (now: number): void => {
        const progress = Math.min(1, Math.max(0, (now - began) / GLIDE_MS))
        glide.current = progress < 1 ? requestAnimationFrame(step) : null
        draw(progress)
      }
      glide.current = requestAnimationFrame(step)
    },
    [stageRef, still, stopGlide],
  )

  useEffect(() => {
    const node = stageRef.current
    if (!node || !enabled) return

    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const delta = Math.max(-MAX_WHEEL_DELTA, Math.min(MAX_WHEEL_DELTA, event.deltaY))
      zoomTo(zoomRef.current * Math.exp(-delta * WHEEL_SENSITIVITY), { x: event.clientX, y: event.clientY }, frameOf(event.target))
    }

    const onScroll = (event: Event): void => {
      const frame = frameOf(event.target)
      if (frame) looking.current = lookingAt(frame)
    }

    let pressed = { x: 0, y: 0 }
    const onClick = (event: MouseEvent): void => {
      if (onControl(event.target) || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 4) return
      onPaperRef.current()
    }

    const touches = new Map<number, { x: number; y: number }>()
    let pinch: { distance: number; zoom: number } | null = null
    let pan: Pan | null = null

    const spread = (): { distance: number; x: number; y: number } => {
      const [a, b] = [...touches.values()]
      if (!a || !b) return { distance: 0, x: 0, y: 0 }
      return { distance: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    }

    const onPointerDown = (event: PointerEvent): void => {
      stopGlide()
      pressed = { x: event.clientX, y: event.clientY }
      if (event.pointerType === 'touch') {
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (touches.size === 2) pinch = { distance: spread().distance, zoom: zoomRef.current }
        return
      }
      if (event.pointerType !== 'mouse' || (event.button !== WHEEL_BUTTON && (event.button !== 0 || onControl(event.target)))) return
      const frame = frameOf(event.target)
      if (!frame || !overflows(frame)) return
      pan = {
        frame,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: frame.scrollLeft,
        top: frame.scrollTop,
      }
      frame.dataset.panning = 'true'
      event.preventDefault()
    }

    /** Windows would start its own scrolling with this button. */
    const onMouseDown = (event: MouseEvent): void => {
      if (event.button === WHEEL_BUTTON) event.preventDefault()
    }

    const onPointerMove = (event: PointerEvent): void => {
      if (touches.has(event.pointerId)) {
        touches.set(event.pointerId, { x: event.clientX, y: event.clientY })
        if (!pinch || touches.size !== 2 || pinch.distance <= 0) return
        const now = spread()
        zoomTo((pinch.zoom * now.distance) / pinch.distance, now, frameOf(event.target))
        return
      }
      if (!pan || event.pointerId !== pan.pointerId) return
      pan.frame.scrollLeft = pan.left - (event.clientX - pan.x)
      pan.frame.scrollTop = pan.top - (event.clientY - pan.y)
    }

    const onPointerEnd = (event: PointerEvent): void => {
      touches.delete(event.pointerId)
      if (touches.size < 2) pinch = null
      if (pan && event.pointerId === pan.pointerId) {
        delete pan.frame.dataset.panning
        pan = null
      }
    }

    node.addEventListener('wheel', onWheel, { passive: false })
    node.addEventListener('scroll', onScroll, { capture: true, passive: true })
    node.addEventListener('click', onClick)
    node.addEventListener('pointerdown', onPointerDown)
    node.addEventListener('mousedown', onMouseDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)
    return () => {
      node.removeEventListener('wheel', onWheel)
      node.removeEventListener('scroll', onScroll, { capture: true })
      node.removeEventListener('click', onClick)
      node.removeEventListener('pointerdown', onPointerDown)
      node.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
    }
  }, [stageRef, enabled, zoomTo, stopGlide])

  return { glideTo, keep }
}
