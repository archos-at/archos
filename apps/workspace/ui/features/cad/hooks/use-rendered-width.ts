'use client'

import { useCallback, useRef, useState } from 'react'

/** How wide an element really stands on the screen, in CSS pixels; null before it is measured. */
export function useRenderedWidth(): { ref: (element: Element | null) => void; width: number | null } {
  const [width, setWidth] = useState<number | null>(null)
  const watching = useRef<ResizeObserver | null>(null)
  const ref = useCallback((element: Element | null) => {
    watching.current?.disconnect()
    watching.current = null
    if (!element) return
    const measure = (): void => {
      const now = Math.round(element.getBoundingClientRect().width)
      if (now > 0) setWidth(now)
    }
    measure()
    watching.current = new ResizeObserver(measure)
    watching.current.observe(element)
  }, [])
  return { ref, width }
}
