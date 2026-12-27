'use client'

import { useLayoutEffect, useState, type CSSProperties } from 'react'

const isZoomed = (viewport: VisualViewport): boolean => Math.abs(viewport.scale - 1) >= 0.01

/** What a keyboard on the glass has pushed out of sight above `top`. */
function pannedAway(top: number): number {
  const viewport = window.visualViewport
  return viewport && !isZoomed(viewport) ? Math.max(0, viewport.offsetTop - top) : 0
}

/** Where the page beside the sidebar stands, for what lies over exactly that. */
export function usePageBox(active: boolean): CSSProperties | undefined {
  const [box, setBox] = useState<CSSProperties | undefined>(undefined)
  useLayoutEffect(() => {
    if (!active) return
    const main = document.getElementById('main-content')
    if (!main) return
    const measure = () => {
      const rect = main.getBoundingClientRect()
      const hidden = pannedAway(rect.top)
      setBox(rect.width > 0 ? { top: rect.top + hidden, left: rect.left, width: rect.width, height: rect.height - hidden } : undefined)
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(main)
    window.addEventListener('resize', measure)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [active])
  return active ? box : undefined
}
