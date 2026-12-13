import { useEffect, useRef } from 'react'
import type { DocumentRoom } from './use-document-room'

export function useReadOnReturn(enabled: boolean, roomStatus: DocumentRoom['status'], read: () => Promise<unknown>): void {
  const wasLive = useRef(roomStatus === 'live')
  const everLive = useRef(roomStatus === 'live')
  useEffect(() => {
    const live = roomStatus === 'live'
    const back = live && !wasLive.current && everLive.current
    wasLive.current = live
    everLive.current ||= live
    if (enabled && back) void read().catch(() => {})
  }, [enabled, roomStatus, read])
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void read().catch(() => {})
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [enabled, read])
}
