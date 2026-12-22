'use client'

import { afterUnheld, UNDO_MS } from '@/components/ui/undo-toast'
import { useCallback, useEffect, useRef, useState } from 'react'

export interface UndoableArchive {
  pendingIds: ReadonlySet<string>
  request: (itemId: string) => void
  undo: (itemId: string) => void
}

export function useUndoableArchive(
  archive: (itemId: string) => Promise<void>,
  delayMs: number = UNDO_MS,
): UndoableArchive {
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set())
  const timers = useRef(new Map<string, () => void>())
  const archiveRef = useRef(archive)
  useEffect(() => {
    archiveRef.current = archive
  }, [archive])

  const forget = useCallback((itemId: string): void => {
    setPendingIds((current) => {
      if (!current.has(itemId)) return current
      const next = new Set(current)
      next.delete(itemId)
      return next
    })
  }, [])

  const commit = useCallback(
    (itemId: string): void => {
      const cancel = timers.current.get(itemId)
      if (cancel === undefined) return
      cancel()
      timers.current.delete(itemId)
      void archiveRef.current(itemId).finally(() => forget(itemId))
    },
    [forget],
  )

  const request = useCallback(
    (itemId: string): void => {
      if (timers.current.has(itemId)) return
      setPendingIds((current) => new Set(current).add(itemId))
      timers.current.set(
        itemId,
        afterUnheld(() => commit(itemId), delayMs),
      )
    },
    [commit, delayMs],
  )

  const undo = useCallback(
    (itemId: string): void => {
      const cancel = timers.current.get(itemId)
      if (cancel === undefined) return
      cancel()
      timers.current.delete(itemId)
      forget(itemId)
    },
    [forget],
  )

  useEffect(() => {
    const flush = (): void => {
      for (const itemId of [...timers.current.keys()]) commit(itemId)
    }
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [commit])

  return { pendingIds, request, undo }
}
