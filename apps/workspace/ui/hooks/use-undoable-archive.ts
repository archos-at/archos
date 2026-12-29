'use client'

import { afterUnheld, UNDO_MS } from '@/components/ui/undo-toast'
import { useCallback, useEffect, useRef, useState } from 'react'

export interface UndoableArchive {
  pendingIds: ReadonlySet<string>
  request: (itemId: string) => void
  undo: (itemId: string) => void
}

export interface UndoableArchiveOptions {
  delayMs?: number
  /** Undo after the write was sent: runs once it has landed, and not when `archive` answered false. */
  takeBack?: (itemId: string) => Promise<unknown>
}

export function useUndoableArchive(
  archive: (itemId: string) => Promise<void | boolean>,
  { delayMs = UNDO_MS, takeBack }: UndoableArchiveOptions = {},
): UndoableArchive {
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set())
  const timers = useRef(new Map<string, () => void>())
  const sent = useRef(new Map<string, Promise<void | boolean>>())
  const archiveRef = useRef(archive)
  const takeBackRef = useRef(takeBack)
  useEffect(() => {
    archiveRef.current = archive
    takeBackRef.current = takeBack
  }, [archive, takeBack])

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
      const landed = archiveRef.current(itemId).finally(() => forget(itemId))
      sent.current.set(itemId, landed)
    },
    [forget],
  )

  const request = useCallback(
    (itemId: string): void => {
      if (timers.current.has(itemId)) return
      sent.current.delete(itemId)
      setPendingIds((current) => new Set(current).add(itemId))
      timers.current.set(itemId, delayMs > 0 ? afterUnheld(() => commit(itemId), delayMs) : () => undefined)
      if (delayMs <= 0) commit(itemId)
    },
    [commit, delayMs],
  )

  const undo = useCallback(
    (itemId: string): void => {
      const cancel = timers.current.get(itemId)
      if (cancel === undefined) {
        const landed = sent.current.get(itemId)
        sent.current.delete(itemId)
        void landed?.then((done) => (done === false ? undefined : takeBackRef.current?.(itemId)))
        return
      }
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
