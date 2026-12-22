'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { CadCode } from '@/lib/cad/link-wire'
import { problemOf, type CadProblem } from '../lib/client'
import { useCadClient } from './client-context'

export type PairingProblem = CadProblem | 'not-made'

export interface HostPairing {
  waiting: boolean
  problem: PairingProblem | null
  /** Without a code, a fresh one is made for this very machine. */
  connect: (code?: string) => Promise<void>
}

const CONFIRM_MS = 120_000

export function useHostPairing(connected: boolean): HostPairing {
  const client = useCadClient()
  const [state, setState] = useState<{ waiting: boolean; problem: PairingProblem | null }>({
    waiting: false,
    problem: null,
  })
  const giveUp = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stop = useCallback((problem: PairingProblem | null) => {
    if (giveUp.current) clearTimeout(giveUp.current)
    giveUp.current = null
    setState({ waiting: false, problem })
  }, [])

  useEffect(() => {
    if (connected) stop(null)
  }, [connected, stop])
  useEffect(
    () => () => {
      if (giveUp.current) clearTimeout(giveUp.current)
    },
    []
  )

  const connect = useCallback(
    async (given?: string) => {
      const host = window.CadHost
      if (!host) return
      setState({ waiting: true, problem: null })
      let code = given
      try {
        code ??= (await client.createCode()).code
      } catch (error) {
        stop(problemOf(error))
        return
      }
      giveUp.current = setTimeout(() => stop('not-made'), CONFIRM_MS)
      await host.connect(code).catch(() => stop('not-made'))
    },
    [client, stop]
  )
  return { ...state, connect }
}

export interface OneTimeCode {
  code: CadCode | null
  over: boolean
  busy: boolean
  problem: CadProblem | null
  create: () => Promise<void>
}

export function useOneTimeCode(): OneTimeCode {
  const client = useCadClient()
  const [code, setCode] = useState<CadCode | null>(null)
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<CadProblem | null>(null)

  useEffect(() => {
    if (!code) return
    const left = new Date(code.expiresAt).getTime() - Date.now()
    setOver(left <= 0)
    if (left <= 0) return
    const timer = setTimeout(() => setOver(true), left)
    return () => clearTimeout(timer)
  }, [code])

  const create = useCallback(async () => {
    setBusy(true)
    setProblem(null)
    try {
      setCode(await client.createCode())
    } catch (error) {
      setProblem(problemOf(error))
    } finally {
      setBusy(false)
    }
  }, [client])
  return { code, over, busy, problem, create }
}
