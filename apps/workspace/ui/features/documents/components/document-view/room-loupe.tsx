'use client'

import { useEffect, useRef, type JSX, type RefObject } from 'react'
import type { Place } from '../../lib/plan-rooms'
import { at } from '../../lib/review-overlay-geometry'

const LOUPE_PX = 96
const LOUPE_ZOOM = 2
const LOUPE_LIFT_PX = 88
const CROSS_ARM_PX = 9
const CROSS_GAP_PX = 3
export const ABOVE_LOUPE_PX = -LOUPE_LIFT_PX - LOUPE_PX / 2 - 6

export const coarsePointer = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches

export interface LoupeSource {
  canvas: HTMLCanvasElement
  box: DOMRect
}

/** The sharpest of the page's pictures that holds the point: the sharp part where it covers it, else the whole page. */
export function loupeSource(canvases: readonly HTMLCanvasElement[], x: number, y: number): LoupeSource | null {
  let best: LoupeSource | null = null
  for (const canvas of canvases) {
    const box = canvas.getBoundingClientRect()
    const holds = canvas.width > 0 && box.width > 0 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    if (holds && (!best || canvas.width / box.width > best.canvas.width / best.box.width)) best = { canvas, box }
  }
  return best
}

function drawLoupe(target: HTMLCanvasElement, layer: HTMLDivElement, point: Place): void {
  const overlay = layer.parentElement
  const sheet = overlay?.parentElement
  const context = target.getContext('2d')
  if (!overlay || !sheet || !context) return
  const pixels = Math.round(LOUPE_PX * (window.devicePixelRatio || 1))
  if (target.width !== pixels || target.height !== pixels) {
    target.width = pixels
    target.height = pixels
  }
  context.clearRect(0, 0, pixels, pixels)
  const frame = layer.getBoundingClientRect()
  const x = frame.left + point[0] * frame.width
  const y = frame.top + point[1] * frame.height
  const pictures = Array.from(sheet.querySelectorAll('canvas')).filter((canvas) => !overlay.contains(canvas))
  const source = loupeSource(pictures, x, y)
  if (!source) return
  const scale = source.canvas.width / source.box.width
  const span = (LOUPE_PX / LOUPE_ZOOM) * scale
  const sx = (x - source.box.left) * scale - span / 2
  const sy = (y - source.box.top) * scale - span / 2
  context.drawImage(source.canvas, sx, sy, span, span, 0, 0, pixels, pixels)
}

const CROSS = [
  `M ${-CROSS_ARM_PX} 0 H ${-CROSS_GAP_PX}`,
  `M ${CROSS_GAP_PX} 0 H ${CROSS_ARM_PX}`,
  `M 0 ${-CROSS_ARM_PX} V ${-CROSS_GAP_PX}`,
  `M 0 ${CROSS_GAP_PX} V ${CROSS_ARM_PX}`,
].join(' ')

export function RoomLoupe({ layer, at: point }: { layer: RefObject<HTMLDivElement | null>; at: Place }): JSX.Element {
  const loupe = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (loupe.current && layer.current) drawLoupe(loupe.current, layer.current, point)
  }, [layer, point])
  return (
    <span
      aria-hidden
      data-testid="plan-room-loupe"
      className="bg-sheet animate-in fade-in-0 duration-quick pointer-events-none absolute z-40 -translate-x-1/2 overflow-hidden rounded-full shadow-md ease-out motion-reduce:animate-none"
      style={{ ...at(point[0], point[1]), width: LOUPE_PX, height: LOUPE_PX, marginTop: -LOUPE_LIFT_PX - LOUPE_PX / 2 }}
    >
      <canvas ref={loupe} className="size-full" />
      <svg
        data-testid="plan-room-loupe-cross"
        viewBox={`${-CROSS_ARM_PX} ${-CROSS_ARM_PX} ${CROSS_ARM_PX * 2} ${CROSS_ARM_PX * 2}`}
        className="text-paper-ink absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 overflow-visible"
        style={{ width: CROSS_ARM_PX * 2, height: CROSS_ARM_PX * 2 }}
      >
        <path d={CROSS} stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" fill="none" />
      </svg>
    </span>
  )
}
