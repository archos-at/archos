'use client'

import { useLayoutEffect, useState, type RefObject } from 'react'

export interface ElementSize {
  width: number
  height: number
}

/** The size of a box without border or padding: measured at layout, then followed. */
export function useElementSize(ref: RefObject<HTMLElement | null>): ElementSize {
  const [size, setSize] = useState<ElementSize>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    const keep = (width: number, height: number) =>
      setSize((current) => (current.width === width && current.height === height ? current : { width, height }))
    keep(node.offsetWidth, node.offsetHeight)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => keep(entry.contentRect.width, entry.contentRect.height || 0))
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])
  return size
}
