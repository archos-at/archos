import { useEffect } from 'react'
import type { DocumentRoom } from './use-document-room'

/** Reads again shortly after the room says that marks changed; events that follow each other are read once. */
export function useReadAfterMarksChange(
  room: Pick<DocumentRoom, 'onAnnotationsChanged' | 'peerId'>,
  read: () => Promise<unknown>,
  { enabled, waitMs = 150, ownToo = false }: { enabled: boolean; waitMs?: number; ownToo?: boolean }
): void {
  const { onAnnotationsChanged, peerId } = room
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = onAnnotationsChanged((event) => {
      if (!ownToo && event.actor.peerId && event.actor.peerId === peerId) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void read().catch(() => {}), waitMs)
    })
    return () => {
      unsubscribe()
      if (timer) clearTimeout(timer)
    }
  }, [enabled, onAnnotationsChanged, peerId, read, waitMs, ownToo])
}
