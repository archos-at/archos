'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { createServerCode } from '@/adapters/api/file-server-client'
import type { FileServerCode } from '@/lib/file-server/wire'

export interface ConnectCode {
  code: FileServerCode | null
  state: 'making' | 'ready' | 'expired' | 'failed'
  renew: () => void
}

/** Makes one when first shown. An expired one stays gone until the person asks for another. */
export function useConnectCode(): ConnectCode {
  const [code, setCode] = useState<FileServerCode | null>(null)
  const [state, setState] = useState<ConnectCode['state']>('making')
  const asked = useRef(0)

  const renew = useCallback((): void => {
    const mine = ++asked.current
    setState('making')
    createServerCode().then(
      (made) => {
        if (asked.current !== mine) return
        setCode(made)
        setState('ready')
      },
      () => {
        if (asked.current === mine) setState('failed')
      }
    )
  }, [])

  useEffect(() => {
    renew()
    return () => {
      asked.current += 1
    }
  }, [renew])

  useEffect(() => {
    if (state !== 'ready' || !code) return
    const timer = setTimeout(() => setState('expired'), Math.max(0, Date.parse(code.expiresAt) - Date.now()))
    return () => clearTimeout(timer)
  }, [state, code])

  return { code, state, renew }
}
