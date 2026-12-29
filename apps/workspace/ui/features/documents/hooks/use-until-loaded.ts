'use client'

import { useLayoutEffect, useRef } from 'react'
import { useDelayedFlag } from '@/hooks/use-transient-flag'

export const LEVEL_WAIT_MS = 300

/** What was last shown, for as long as what follows it is a short wait: a listing that is there in a moment takes its place in one step, without a placeholder between the two. */
export function useUntilLoaded<T>(value: T, loading: boolean): { shown: T; waiting: boolean } {
  const settled = useRef<{ value: T } | null>(null)
  const late = useDelayedFlag(loading, LEVEL_WAIT_MS)
  useLayoutEffect(() => {
    if (!loading) settled.current = { value }
  })
  const held = loading && !late ? settled.current : null
  return { shown: held ? held.value : value, waiting: held !== null }
}
