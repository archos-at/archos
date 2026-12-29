'use client'

import { useState } from 'react'

/** The class that fades in what has taken another's place under `key`. What is there first is simply there. */
export function useArrivesOnChange(key: string): string | undefined {
  const [shown, setShown] = useState({ key, changed: false })
  if (shown.key !== key) setShown({ key, changed: true })
  return shown.changed ? 'animate-arrive motion-reduce:animate-none' : undefined
}
