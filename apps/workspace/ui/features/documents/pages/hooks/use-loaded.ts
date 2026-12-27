'use client'

import { useEffect, useRef, useState } from 'react'

export type Loaded<T> = { readonly state: 'loading' | 'failed'; readonly value: null } | { readonly state: 'ready'; readonly value: T }

const LOADING = { state: 'loading', value: null } as const

export function useLoaded<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>, { everyMs }: { everyMs?: number } = {}): Loaded<T> {
  const [loaded, setLoaded] = useState<Loaded<T>>(LOADING)
  const latest = useRef(load)
  useEffect(() => {
    latest.current = load
  })
  useEffect(() => {
    if (key === null) return
    const leaving = new AbortController()
    const read = (): void => {
      latest.current(leaving.signal).then(
        (value) => {
          if (!leaving.signal.aborted) setLoaded({ state: 'ready', value })
        },
        () => {
          if (!leaving.signal.aborted) setLoaded((shown) => (shown.state === 'ready' ? shown : { state: 'failed', value: null }))
        }
      )
    }
    setLoaded(LOADING)
    read()
    const timer = everyMs === undefined ? null : window.setInterval(() => document.visibilityState === 'visible' && read(), everyMs)
    return () => {
      leaving.abort()
      if (timer !== null) window.clearInterval(timer)
    }
  }, [key, everyMs])
  return loaded
}
