'use client'

import { useCallback, useState } from 'react'
import { isOutdated, refusalOf } from '../lib/refusals'

export interface DecisionWrite {
  busy: boolean
  /** The key under `refused`, until the next attempt. */
  refused: string | null
  forget: () => void
  run: <T>(write: () => Promise<T>) => Promise<T | null>
}

/** One write at a time. A refusal that says the log moved on reads it again, so the reader answers what stands there now. */
export function useDecisionWrite(readAgain: () => Promise<void>): DecisionWrite {
  const [busy, setBusy] = useState(false)
  const [refused, setRefused] = useState<string | null>(null)
  const run = useCallback(
    async <T>(write: () => Promise<T>): Promise<T | null> => {
      setBusy(true)
      setRefused(null)
      try {
        return await write()
      } catch (error) {
        const refusal = refusalOf(error)
        setRefused(refusal)
        if (isOutdated(refusal)) await readAgain()
        return null
      } finally {
        setBusy(false)
      }
    },
    [readAgain]
  )
  const forget = useCallback(() => setRefused(null), [])
  return { busy, refused, run, forget }
}
