'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

export interface Loaded<T> {
  data: T | null
  problem: unknown
  loading: boolean
  reload: () => Promise<void>
  replace: (next: T) => void
}

interface Held<T> {
  key: string
  data: T | null
  problem: unknown
  loading: boolean
}

interface Beforehand<T> {
  /** What the server sent with the page: it needs no first reading. */
  initial?: T | null
  /** What was read under this key before: shown until the new reading is there. */
  known?: T | null
  everyMs?: number
}

/** Reads again for every new key, and every so often while the page is looked at. An answer that was overtaken is dropped. */
export function useLoaded<T>(key: string, load: (signal: AbortSignal) => Promise<T>, { initial = null, known = null, everyMs }: Beforehand<T> = {}): Loaded<T> {
  const [held, setHeld] = useState<Held<T>>({ key, data: initial, problem: null, loading: initial === null })
  const given = useRef(initial === null ? null : key)
  const loader = useRef(load)
  useEffect(() => {
    loader.current = load
  })
  const running = useRef<AbortController | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    running.current?.abort()
    const mine = new AbortController()
    running.current = mine
    setHeld((now) => (now.key === key ? { ...now, loading: true } : { key, data: null, problem: null, loading: true }))
    const settle = (next: (now: Held<T>) => Held<T>): void => {
      if (running.current !== mine) return
      running.current = null
      setHeld(next)
    }
    try {
      const data = await loader.current(mine.signal)
      settle(() => ({ key, data, problem: null, loading: false }))
    } catch (problem) {
      settle((now) => ({ ...now, problem, loading: false }))
    }
  }, [key])

  useEffect(() => {
    if (given.current !== key) {
      given.current = null
      void reload()
    }
    return () => {
      running.current?.abort()
      running.current = null
    }
  }, [key, reload])

  useEffect(() => {
    if (!everyMs) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && !running.current) void reload()
    }, everyMs)
    return () => clearInterval(timer)
  }, [everyMs, reload])

  const replace = useCallback(
    (data: T): void => {
      running.current?.abort()
      running.current = null
      setHeld({ key, data, problem: null, loading: false })
    },
    [key]
  )

  const current = held.key === key ? held : { data: null, problem: null, loading: true }
  return { data: current.data ?? known, problem: current.problem, loading: current.loading, reload, replace }
}
