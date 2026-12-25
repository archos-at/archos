'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { KnowledgeBaseStatus } from '@/lib/knowledge/service'

export const POLL_INTERVAL_MS = 3_500
export const MAX_POLLS = 60

export interface IngestWatch {
  timedOut: boolean
  watch: (names: readonly string[]) => void
}

export function useIngestWatch(
  fetchStatus: () => Promise<KnowledgeBaseStatus>,
  onStatus: (status: KnowledgeBaseStatus) => void
): IngestWatch {
  const [timedOut, setTimedOut] = useState(false)

  const watchedRef = useRef<ReadonlySet<string>>(new Set())
  const generationRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fetchRef = useRef(fetchStatus)
  const onStatusRef = useRef(onStatus)
  useEffect(() => {
    fetchRef.current = fetchStatus
    onStatusRef.current = onStatus
  }, [fetchStatus, onStatus])

  const cancel = useCallback(() => {
    generationRef.current += 1
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
  }, [])

  useEffect(() => cancel, [cancel])

  const watch = useCallback(
    (names: readonly string[]) => {
      watchedRef.current = new Set([...watchedRef.current, ...names])
      if (watchedRef.current.size === 0) return
      cancel()
      const generation = generationRef.current
      let polls = 0
      setTimedOut(false)

      const tick = async (): Promise<void> => {
        timerRef.current = null
        polls += 1
        let status: KnowledgeBaseStatus | null = null
        try {
          status = await fetchRef.current()
        } catch {
          // A transient failure: keep polling until the ceiling.
        }
        if (generation !== generationRef.current) return

        if (status) onStatusRef.current(status)
        if (status && !status.files.some((file) => file.state === 'pending' && watchedRef.current.has(file.fileName))) {
          watchedRef.current = new Set()
          return
        }
        if (polls >= MAX_POLLS) {
          setTimedOut(true)
          return
        }
        timerRef.current = setTimeout(() => void tick(), POLL_INTERVAL_MS)
      }

      timerRef.current = setTimeout(() => void tick(), POLL_INTERVAL_MS)
    },
    [cancel]
  )

  return { timedOut, watch }
}
