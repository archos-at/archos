'use client'

import { useEffect, useState } from 'react'

const SETTLE_MS = 120

/** The value once it has stopped changing; while a zoom runs it stays what it was before. */
export function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    if (Object.is(value, settled)) return
    const timer = window.setTimeout(() => setSettled(value), SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [value, settled])
  return settled
}
