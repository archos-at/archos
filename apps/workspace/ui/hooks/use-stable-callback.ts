'use client'

import { useCallback, useLayoutEffect, useRef } from 'react'

/** The same function on every render, calling the latest one: for event handlers of memoized rows, never while rendering. */
export function useStableCallback<Args extends unknown[], Result>(callback: (...args: Args) => Result): (...args: Args) => Result {
  const latest = useRef(callback)
  useLayoutEffect(() => {
    latest.current = callback
  })
  return useCallback((...args: Args) => latest.current(...args), [])
}
