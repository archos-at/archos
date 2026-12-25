'use client'

import { useEffect, useState, type RefObject } from 'react'
import type { PixelBox, SheetSize, SheetView } from '@/components/place-marks'

const INSET = 8
/** The page and zoom bar floats over the foot of the stage. */
const BAR = 60

const scrollerOf = (node: HTMLElement): HTMLElement | null => {
  for (let parent = node.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  }
  return null
}

/** Where a node lies in its scroller by layout alone, so a zoom still running does not count. */
function layoutOffset(node: HTMLElement, scroller: HTMLElement): { left: number; top: number } {
  let left = 0
  let top = 0
  let at: Element | null = node
  while (at instanceof HTMLElement && at !== scroller && scroller.contains(at)) {
    left += at.offsetLeft
    top += at.offsetTop
    at = at.offsetParent
  }
  return at === scroller ? { left, top } : { left: left - scroller.offsetLeft, top: top - scroller.offsetTop }
}

const TOOLS = '[data-testid="plan-rail"] > *'

const onScreen = (page: HTMLElement | undefined, scroller: HTMLElement): boolean => {
  if (!page) return false
  const { top } = layoutOffset(page, scroller)
  return top + page.offsetHeight > scroller.scrollTop + INSET && top < scroller.scrollTop + scroller.clientHeight - BAR
}

function endsOf(node: HTMLElement, scroller: HTMLElement): Pick<SheetView, 'first' | 'last'> {
  const pages = Array.from(scroller.querySelectorAll<HTMLElement>('[data-page]'))
  const at = pages.findIndex((page) => page.contains(node))
  return { first: !onScreen(pages[at - 1], scroller), last: !onScreen(pages[at + 1], scroller) }
}

function viewOn(node: HTMLElement, scroller: HTMLElement): SheetView | null {
  const at = layoutOffset(node, scroller)
  const left = Math.max(0, scroller.scrollLeft - at.left + INSET)
  const top = Math.max(0, scroller.scrollTop - at.top + INSET)
  const right = Math.min(node.offsetWidth, scroller.scrollLeft + scroller.clientWidth - at.left - INSET)
  const bottom = Math.min(node.offsetHeight, scroller.scrollTop + scroller.clientHeight - at.top - BAR)
  if (right <= left || bottom <= top) return null
  const rail = scroller.closest('[data-testid="document-view"]')?.querySelector(TOOLS)?.getBoundingClientRect()
  const stage = scroller.getBoundingClientRect()
  const tools = rail && rail.width > 0
    ? {
        left: rail.left - stage.left + scroller.scrollLeft - at.left - INSET,
        top: rail.top - stage.top + scroller.scrollTop - at.top - INSET,
        width: rail.width + 2 * INSET,
        height: rail.height + 2 * INSET,
      }
    : null
  return { left, top, width: right - left, height: bottom - top, tools, ...endsOf(node, scroller) }
}

const sameBox = (a: PixelBox | null | undefined, b: PixelBox | null | undefined): boolean =>
  a === b || (a != null && b != null && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height)

/** The part of a sheet that is on screen, in the sheet's drawn pixels; null while none of it is. */
export function useSheetView(anchor: RefObject<HTMLElement | null>, { wanted, size }: { wanted: boolean; size: SheetSize }): SheetView | null {
  const [view, setView] = useState<SheetView | null>(null)
  const { width, height } = size
  useEffect(() => {
    const node = anchor.current
    const scroller = node && scrollerOf(node)
    if (!wanted || !node || !scroller) return
    let frame = 0
    const read = (): void => {
      frame = 0
      const next = viewOn(node, scroller)
      setView((current) => (sameBox(current, next) && current?.first === next?.first && current?.last === next?.last && sameBox(current?.tools, next?.tools) ? current : next))
    }
    const soon = (): void => {
      if (frame === 0) frame = requestAnimationFrame(read)
    }
    read()
    scroller.addEventListener('scroll', soon, { passive: true })
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon)
    resize?.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', soon)
      resize?.disconnect()
      if (frame !== 0) cancelAnimationFrame(frame)
    }
  }, [anchor, wanted, width, height])
  return wanted ? view : null
}
