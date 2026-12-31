'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { CadCode } from '@/lib/cad/link-wire'
import { problemOf, type CadProblem } from '../lib/client'
import { readHostStatus, signInReasonOf, type CadHostBridge, type SignInReason } from '../lib/host'
import { useCadClient } from './client-context'
import { useCadHost } from './use-cad-host'

export type PairingProblem = CadProblem | SignInReason | 'not-made'

export interface HostPairing {
  waiting: boolean
  problem: PairingProblem | null
  /** Without a code, a fresh one is made for this very machine. */
  connect: (code?: string) => Promise<void>
}

const CONFIRM_MS = 120_000
const LOOK_MS = 300
const TAKEN_UP_MS = 5_000
const ADDON_ASKS_AGAIN_MS = 2_200

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The add-on answers false when it cannot ask right now; the code was then never sent. */
async function takesCode(host: CadHostBridge, code: string): Promise<boolean> {
  if ((await host.connect(code)) !== false) return true
  await pause(ADDON_ASKS_AGAIN_MS)
  return (await host.connect(code)) !== false
}

/** Until the sign-in is over: why it came to nothing, or null after a yes and after the person's own no. */
async function outcomeOf(host: CadHostBridge, stillWanted: () => boolean): Promise<PairingProblem | null> {
  const began = Date.now()
  let takenUp = false
  while (stillWanted() && Date.now() - began < CONFIRM_MS) {
    await pause(LOOK_MS)
    const status = readHostStatus(await host.getStatus().catch(() => null))
    const underWay = status?.state === 'connecting' || status?.state === 'asking'
    takenUp ||= underWay
    if (status && !underWay && (takenUp || Date.now() - began > TAKEN_UP_MS)) return signInReasonOf(status)
  }
  return 'not-made'
}

export function useHostPairing(): HostPairing {
  const client = useCadClient()
  const { status } = useCadHost()
  const [state, setState] = useState<{ asked: boolean; waiting: boolean; problem: PairingProblem | null }>({
    asked: false,
    waiting: false,
    problem: null,
  })
  const here = useRef(false)

  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

  const connect = useCallback(
    async (given?: string) => {
      const host = window.CadHost
      if (!host) return
      const stop = (problem: PairingProblem | null) => {
        if (here.current) setState({ asked: true, waiting: false, problem })
      }
      setState({ asked: true, waiting: true, problem: null })
      let code = given
      try {
        code ??= (await client.createCode()).code
      } catch (error) {
        stop(problemOf(error))
        return
      }
      const taken = await takesCode(host, code).catch(() => false)
      stop(taken ? await outcomeOf(host, () => here.current) : 'not-made')
    },
    [client]
  )
  const { asked, waiting, problem } = state
  return { waiting, problem: asked ? problem : signInReasonOf(status), connect }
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
