'use client'

import { useMemo, useState } from 'react'

export interface ActiveRegion {
  active: number | null
  pinned: number | null
  preview: (number: number | null) => void
  pin: (number: number | null) => void
}

export function useActiveRegion(): ActiveRegion {
  const [previewed, preview] = useState<number | null>(null)
  const [pinned, pin] = useState<number | null>(null)
  return useMemo(() => ({ active: previewed ?? pinned, pinned, preview, pin }), [previewed, pinned])
}
