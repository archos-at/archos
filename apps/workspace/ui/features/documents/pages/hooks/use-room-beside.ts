'use client'

import { useLayoutEffect, useState } from 'react'

const ROOM_FOR_BOTH_PX = 1000
const MARGINS_PX = 32

function scrollerOf(element: HTMLElement): Element {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  }
  return document.documentElement
}

/** How tall a pane beside the page can stand, null where the view has no room for one. */
export function useRoomBeside(beside: HTMLElement | null): number | null {
  const [height, setHeight] = useState<number | null>(null)
  useLayoutEffect(() => {
    const frame = beside?.parentElement
    if (!frame) return
    const scroller = scrollerOf(frame)
    const measure = (): void => setHeight(frame.clientWidth >= ROOM_FOR_BOTH_PX ? scroller.clientHeight - MARGINS_PX : null)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [beside])
  return height
}
