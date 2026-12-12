'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RoomView } from '@/lib/document-rooms/wire'
import { STAGE_HEAD, type StageBounds } from '../review/review-stage'
import type { PlanFocus } from './use-plan-marks'

const VIEW = '[data-testid="document-view"]'
const COVER = '[data-stage-cover]'
const BAR = '[data-testid="pdf-controls-dock"] > *'
const EXTENTS_BELOW_PX = 480
const EXTENTS_PAD = 0.03

const laidOutTop = (node: HTMLElement): number | null => {
  const parent = node.offsetParent
  if (!(parent instanceof HTMLElement) || node.offsetHeight === 0) return null
  return parent.getBoundingClientRect().top + parent.clientTop + node.offsetTop
}

/** Pixels of the well's foot the view's open sheets cover; `covers` names which sheets are open, so it is measured again when one opens or closes. */
export function useStageFoot(well: HTMLElement | null, covers: string): number {
  const [foot, setFoot] = useState(0)
  useLayoutEffect(() => {
    if (!well) return
    const nodes = [...(well.closest(VIEW) ?? well).querySelectorAll<HTMLElement>(COVER)]
    const measure = (): void => {
      const bottom = well.getBoundingClientRect().bottom
      const top = Math.min(bottom, ...nodes.map((node) => laidOutTop(node) ?? bottom))
      setFoot(Math.max(0, Math.round(bottom - top)))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    for (const node of [well, ...nodes]) observer.observe(node)
    return () => observer.disconnect()
  }, [well, covers])
  return foot
}

/** The band of the well a card beside a mark may fill: under its head, above the plan's floating bar. */
export function usePlanStage(well: HTMLElement | null): StageBounds {
  return useCallback(() => {
    const box = well?.getBoundingClientRect()
    if (!well || !box || box.height <= 0) return null
    const bar = well.querySelector<HTMLElement>(BAR)?.getBoundingClientRect()
    const floor = bar && bar.height > 0 ? Math.min(box.bottom, bar.top) : box.bottom
    return { top: box.top + STAGE_HEAD, bottom: floor - STAGE_HEAD }
  }, [well])
}

export function drawingExtents(rooms: readonly Pick<RoomView, 'points'>[]): NonNullable<PlanFocus['box']> | null {
  const points = rooms.flatMap((room) => room.points)
  if (points.length < 3) return null
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return [
    Math.max(0, Math.min(...xs) - EXTENTS_PAD),
    Math.max(0, Math.min(...ys) - EXTENTS_PAD),
    Math.min(1, Math.max(...xs) + EXTENTS_PAD),
    Math.min(1, Math.max(...ys) + EXTENTS_PAD),
  ]
}

/** In a pane under 480 px, a plan that opens with nothing to show fits its drawing once, so the pane's height is not spent on margin. */
export function useExtentsFit({
  well,
  file,
  page,
  rooms,
  idle,
  look,
}: {
  well: HTMLElement | null
  file: string
  page: number
  rooms: readonly Pick<RoomView, 'points'>[]
  idle: boolean
  look: (spot: Omit<PlanFocus, 'key'>, key: string) => void
}): void {
  const fitted = useRef<string | null>(null)
  const box = useMemo(() => drawingExtents(rooms), [rooms])
  useEffect(() => {
    const width = well?.clientWidth ?? 0
    if (!well || !idle || !box || fitted.current === file || width <= 0 || width >= EXTENTS_BELOW_PX) return
    fitted.current = file
    look({ page, x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, box, fill: true }, 'extents')
  }, [well, idle, box, file, page, look])
}
