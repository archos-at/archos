'use client'

import { createContext, use, useEffect, useEffectEvent, useRef, useState, type JSX, type ReactNode } from 'react'
import { useAccessToken, useAuth as useAuthKit } from '@workos-inc/authkit-nextjs/components'
import { useAppConfig } from '@/shared/context'
import { SIGNED_IN_CHANNEL } from '@/shared/session/sign-in-beside'
import { whoIsSignedIn } from '@/shared/session/who-is-signed-in'

export type SessionAbsence = 'signed-out' | 'without-organization'

const FIRST_PAUSE_MS = 1_000
const LONGEST_PAUSE_MS = 10_000

const SessionAbsenceContext = createContext<SessionAbsence | null>(null)

/** Why nobody is signed in, once the server has said so. Null while someone is, or while it could not be asked. */
export const useSessionAbsence = (): SessionAbsence | null => use(SessionAbsenceContext)

export function SessionStanding({ children }: { children: ReactNode }): JSX.Element {
  const { authRequired } = useAppConfig()
  const { user, loading, getAuth } = useAuthKit()
  const { accessToken, loading: tokenLoading, error: tokenError, getAccessToken } = useAccessToken()
  const [absence, setAbsence] = useState<SessionAbsence | null>(null)
  const asked = useRef(0)

  const present = Boolean(user && accessToken)
  const missing = authRequired && !loading && !tokenLoading && (!user || (!accessToken && Boolean(tokenError)))

  useEffect(() => {
    if (!present) return
    asked.current = 0
    setAbsence(null)
  }, [present])

  const fetchSessionAgain = useEffectEvent(async (): Promise<void> => {
    await (user ? getAccessToken() : getAuth())
  })

  useEffect(() => {
    if (!missing) return
    let current = true
    let timer: number | undefined

    const askAfter = (pause: number): void => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => void ask(), pause)
    }
    const ask = async (): Promise<void> => {
      asked.current += 1
      const now = await whoIsSignedIn()
      if (!current) return
      if (now === 'nobody') return setAbsence('signed-out')
      if (now === 'without-organization') return setAbsence('without-organization')
      if (now !== 'unknown') {
        setAbsence(null)
        await fetchSessionAgain().catch(() => undefined)
      }
      if (current) askAfter(pauseAfter(asked.current))
    }
    const askNow = (): void => {
      if (document.visibilityState === 'visible') askAfter(0)
    }

    askAfter(asked.current === 0 ? 0 : pauseAfter(asked.current))
    const channel = new BroadcastChannel(SIGNED_IN_CHANNEL)
    channel.addEventListener('message', askNow)
    window.addEventListener('focus', askNow)
    window.addEventListener('online', askNow)
    document.addEventListener('visibilitychange', askNow)
    return () => {
      current = false
      window.clearTimeout(timer)
      channel.close()
      window.removeEventListener('focus', askNow)
      window.removeEventListener('online', askNow)
      document.removeEventListener('visibilitychange', askNow)
    }
  }, [missing])

  return <SessionAbsenceContext value={absence}>{children}</SessionAbsenceContext>
}

const pauseAfter = (asked: number): number => Math.min(FIRST_PAUSE_MS * 2 ** (asked - 1), LONGEST_PAUSE_MS)
