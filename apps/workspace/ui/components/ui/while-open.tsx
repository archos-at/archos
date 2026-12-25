'use client'

import { Fragment, useEffect, useState, type JSX, type ReactNode } from 'react'

export const LONGER_THAN_ANY_EXIT_MS = 400

/** Mounts a window while there is something for it to show, and then, still holding that, for as long as it takes to close. */
export function WhileOpen<T>({
  value,
  children,
}: {
  value: T | null | undefined | false | ''
  children: (value: T, open: boolean) => ReactNode
}): JSX.Element | null {
  const wanted = value || null
  const open = wanted !== null
  const [held, setHeld] = useState<{ value: T; opening: number } | null>(wanted === null ? null : { value: wanted, opening: 0 })
  const [wasOpen, setWasOpen] = useState(open)

  if (wanted !== null && (held === null || held.value !== wanted || !wasOpen)) {
    setHeld({ value: wanted, opening: (held?.opening ?? 0) + (wasOpen ? 0 : 1) })
  }
  if (open !== wasOpen) setWasOpen(open)

  useEffect(() => {
    if (open) return
    const closed = window.setTimeout(() => setHeld(null), LONGER_THAN_ANY_EXIT_MS)
    return () => window.clearTimeout(closed)
  }, [open])

  return held && <Fragment key={held.opening}>{children(held.value, open)}</Fragment>
}
