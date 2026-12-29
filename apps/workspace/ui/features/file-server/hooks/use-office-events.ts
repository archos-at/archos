'use client'

import { useEffect, useRef } from 'react'
import { useAuth } from '@/adapters/auth'
import { useChannel } from '@/features/realtime/use-channel'
import { FILE_SERVER_CHANNEL_KEY, fileServerEventSchema, type FileServerEvent } from '@/lib/file-server/live-events'

type Heard = FileServerEvent & { peerId?: never }

const parse = (event: unknown): Heard | null => fileServerEventSchema.safeParse(event).data ?? null

/** Runs whenever something about the office's servers changed, and when the line comes back: what happened meanwhile was never said. */
export function useOfficeEvents(onChange: () => unknown): void {
  const { user } = useAuth()
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  })
  const { status } = useChannel(user ? FILE_SERVER_CHANNEL_KEY : null, { enabled: Boolean(user), parse, onEvent: () => void latest.current() })
  const wasLive = useRef(false)
  const dropped = useRef(false)
  useEffect(() => {
    if (status === 'offline') dropped.current = wasLive.current
    if (status !== 'live') return
    wasLive.current = true
    if (!dropped.current) return
    dropped.current = false
    void latest.current()
  }, [status])
}
