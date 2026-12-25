'use client'

import { useCallback, useEffect, useState } from 'react'
import { listArrivingUploads, type ArrivingUpload } from '@/adapters/api/upload-batches-client'
import { useDocumentsGeneration } from '@/lib/documents/document-changes'

export const ARRIVING_POLL_MS = 5_000
export const ARRIVING_IDLE_MS = 60_000

/** The reader's uploads still being read, null until the first answer. Asked often while something arrives, seldom while nothing does. */
export function useArrivingUploads(enabled: boolean): ArrivingUpload[] | null {
  const [arriving, setArriving] = useState<ArrivingUpload[] | null>(null)
  const [asked, setAsked] = useState(0)
  const generation = useDocumentsGeneration()

  const load = useCallback(async (signal: AbortSignal): Promise<void> => {
    const uploads = await listArrivingUploads(signal).catch(() => null)
    if (signal.aborted) return
    setArriving((current) => uploads ?? current ?? [])
    setAsked((count) => count + 1)
  }, [])

  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [enabled, load, generation])

  const wait = arriving && arriving.length > 0 ? ARRIVING_POLL_MS : ARRIVING_IDLE_MS
  useEffect(() => {
    if (!enabled || asked === 0) return
    const controller = new AbortController()
    const timer = setTimeout(() => void load(controller.signal), wait)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [enabled, asked, wait, load])

  return arriving
}
