'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { getJson, IDLE, isRefusal, type AsyncState } from '../lib/async-request'
import type { BimModelHeaderView } from '../lib/model-header'

export const isBeingExtracted = (model: BimModelHeaderView): boolean =>
  model.status === 'pending' || model.status === 'extracting'

const inFlight = new Map<string, Promise<unknown>>()

function sharedJson<Body>(url: string): Promise<Body> {
  const existing = inFlight.get(url) as Promise<Body> | undefined
  if (existing) return existing
  const request = getJson<Body>(url).finally(() => inFlight.delete(url))
  inFlight.set(url, request)
  return request
}

/** Reads a model, or a list of them, and reads again every `pollMs` while one of them is being extracted. */
export function useExtractionRead<Body, T>(
  url: string | null,
  select: (body: Body) => T,
  isExtracting: (data: T) => boolean,
  pollMs: number
): AsyncState<T> & { reload: () => void; extracting: boolean } {
  const [state, setState] = useState<AsyncState<T>>(IDLE)
  const [tick, setTick] = useState(0)
  const shownFor = useRef<string | null>(null)
  const [extracting, setExtracting] = useState(false)

  useEffect(() => {
    if (!url) {
      shownFor.current = null
      setState(IDLE)
      setExtracting(false)
      return
    }
    let cancelled = false
    if (shownFor.current !== url) setExtracting(false)
    const carryOver = shownFor.current === url
    shownFor.current = url
    setState((previous) => ({
      data: carryOver ? previous.data : null,
      isLoading: true,
      error: null,
    }))
    sharedJson<Body>(url)
      .then((body) => {
        if (cancelled) return
        const data = select(body)
        setState({ data, isLoading: false, error: null })
        setExtracting(isExtracting(data))
      })
      .catch((error: unknown) => {
        if (cancelled) return
        const refused = isRefusal(error)
        if (refused) setExtracting(false)
        setState((previous) =>
          carryOver && previous.data && !refused
            ? { data: previous.data, isLoading: false, error: null }
            : { data: null, isLoading: false, error: 'load-failed' }
        )
      })
    return () => {
      cancelled = true
    }
  }, [url, select, isExtracting, tick])

  const reload = useCallback(() => setTick((value) => value + 1), [])
  useEffect(() => {
    if (!extracting) return
    const timer = setInterval(reload, pollMs)
    return () => clearInterval(timer)
  }, [extracting, reload, pollMs])

  return { ...state, reload, extracting }
}
