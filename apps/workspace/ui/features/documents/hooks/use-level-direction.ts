'use client'

import { useState } from 'react'

/** Which way the last level change went; 0 once the same level is drawn anew in another way (`listing`). */
export function useLevelDirection(depth: number, listing: string = ''): number {
  const [previous, setPrevious] = useState({ depth, listing })
  const [direction, setDirection] = useState(0)

  if (previous.depth === depth && previous.listing === listing) return direction

  const next = previous.depth === depth ? 0 : depth > previous.depth ? 1 : -1
  setPrevious({ depth, listing })
  setDirection(next)
  return next
}
