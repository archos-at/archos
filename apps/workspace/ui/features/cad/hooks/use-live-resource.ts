'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { isAbort, problemOf, type CadProblem } from '../lib/client'

export interface LiveResource<T> {
  data: T | null
  problem: CadProblem | null
  reload: () => Promise<void>
  replace: (next: T) => void
}

interface Held<T> {
  key: string | null
  data: T | null
  problem: CadProblem | null
}

/** One request at a time; reloads asked for meanwhile become a single one after it. */
export function useLiveResource<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>
): LiveResource<T> {
  const [held, setHeld] = useState<Held<T>>({ key, data: null, problem: null })
  const loader = useRef(load)
  loader.current = load
  const run = useRef<{
    key: string
    controller: AbortController
    again: boolean
    done: Promise<void>
  } | null>(null)

  const reload = useCallback((): Promise<void> => {
    if (key === null) return Promise.resolve()
    if (run.current?.key === key) {
      run.current.again = true
      return run.current.done
    }
    const current = {
      key,
      controller: new AbortController(),
      again: false,
      done: Promise.resolve(),
    }
    run.current = current
    current.done = (async () => {
      do {
        current.again = false
        try {
          const data = await loader.current(current.controller.signal)
          if (run.current !== current) return
          if (!current.again) setHeld({ key, data, problem: null })
        } catch (error) {
          if (run.current !== current || isAbort(error)) return
          setHeld((now) => ({
            key,
            data: now.key === key ? now.data : null,
            problem: problemOf(error),
          }))
        }
      } while (current.again)
      run.current = null
    })()
    return current.done
  }, [key])

  useEffect(() => {
    void reload()
    return () => {
      run.current?.controller.abort()
      run.current = null
    }
  }, [reload])

  const replace = useCallback(
    (data: T) => {
      if (run.current) run.current.again = true
      setHeld({ key, data, problem: null })
    },
    [key]
  )

  const mine = held.key === key
  return { data: mine ? held.data : null, problem: mine ? held.problem : null, reload, replace }
}
