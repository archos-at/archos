'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createServerCode } from '@/adapters/api/file-server-client'
import type { FileServerCode } from '@/lib/file-server/wire'

const RENEWED_BEFORE_MS = 10 * 60_000
const SOONEST_MS = 60_000

export interface ConnectCode {
  code: string | null
  failed: boolean
  retry: () => void
}

/** Renewed before it runs out: what stands here always holds a while longer. */
export function useConnectCode(): ConnectCode {
  const [made, setMade] = useState<FileServerCode | null>(null)
  const [failed, setFailed] = useState(false)
  const asked = useRef(0)

  const make = useCallback((): void => {
    const mine = ++asked.current
    const settle = (next: () => void) => () => asked.current === mine && next()
    setFailed(false)
    createServerCode().then(
      (code) => settle(() => setMade(code))(),
      settle(() => setFailed(true))
    )
  }, [])

  useEffect(() => {
    const timer = setTimeout(make, made ? Math.max(SOONEST_MS, Date.parse(made.expiresAt) - Date.now() - RENEWED_BEFORE_MS) : 0)
    return () => clearTimeout(timer)
  }, [made, make])

  useEffect(
    () => () => {
      asked.current += 1
    },
    []
  )

  return { code: made?.code ?? null, failed, retry: make }
}
