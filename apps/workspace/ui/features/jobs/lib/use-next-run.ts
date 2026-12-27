import { useEffect, useState } from 'react'
import { nextOccurrences } from './occurrences'

export function useNextRun(cron: string | null, timezone: string): Date | null {
  const [next, setNext] = useState<Date | null>(null)
  useEffect(() => {
    let current = true
    setNext(null)
    if (cron) void nextOccurrences(cron, timezone, 1).then(([at]) => current && setNext(at ?? null))
    return () => {
      current = false
    }
  }, [cron, timezone])
  return next
}
