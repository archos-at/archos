'use client'

import { useState } from 'react'
import { readStored, writeStored } from '@/features/documents'
import { useMounted } from '@/hooks/use-mounted'

/** An offer that stays away once somebody said no to it in this browser. */
export function useOffer(dismissedAs: string): { shown: boolean; dismiss: () => void } {
  const mounted = useMounted()
  const [dismissed, setDismissed] = useState(false)
  const dismiss = (): void => {
    writeStored(dismissedAs, '1')
    setDismissed(true)
  }
  return { shown: mounted && !dismissed && readStored(dismissedAs) === null, dismiss }
}
