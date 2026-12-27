import { useLayoutEffect, useState, type RefObject } from 'react'

/** The frame's width on the screen; 0 until it is laid out. */
export function useFrameWidth(frame: RefObject<HTMLElement | null>, drawn = true): number {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new ResizeObserver(() => setWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [frame, drawn])
  return width
}
