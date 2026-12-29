'use client'

import { useEffect, useRef } from 'react'

const RESTS_MS = 80

export interface Ahead {
  onPointerEnter: () => void
  onPointerLeave: () => void
  onFocus: () => void
  onBlur: () => void
}

/** Runs once the pointer or the focus rests on something, before it is pressed. */
export function useAhead(ask: () => void): Ahead {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const rest = (): void => {
    clearTimeout(timer.current)
    timer.current = setTimeout(ask, RESTS_MS)
  }
  const leave = (): void => clearTimeout(timer.current)
  return { onPointerEnter: rest, onPointerLeave: leave, onFocus: rest, onBlur: leave }
}
