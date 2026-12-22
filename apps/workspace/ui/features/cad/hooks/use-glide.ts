import { useCallback, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '@/hooks/use-reduced-motion'

const LASTS_MS = 480
const eased = (share: number): number => 1 - (1 - share) ** 3

export interface Glide {
  value: number
  to: (target: number) => void
  jump: (target: number) => void
}

/** A number that moves to its next value within half a second, or at once for a person who wants no motion. */
export function useGlide(initial: number): Glide {
  const still = useReducedMotion()
  const [value, setValue] = useState(initial)
  const now = useRef(initial)
  const frame = useRef(0)
  const jump = useCallback((target: number) => {
    cancelAnimationFrame(frame.current)
    now.current = target
    setValue(target)
  }, [])
  const to = useCallback(
    (target: number) => {
      if (still) return jump(target)
      cancelAnimationFrame(frame.current)
      const from = now.current
      let began: number | undefined
      const step = (time: number): void => {
        began ??= time
        const share = Math.min(1, (time - began) / LASTS_MS)
        now.current = from + (target - from) * eased(share)
        setValue(now.current)
        if (share < 1) frame.current = requestAnimationFrame(step)
      }
      frame.current = requestAnimationFrame(step)
    },
    [jump, still]
  )
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  return { value, to, jump }
}
