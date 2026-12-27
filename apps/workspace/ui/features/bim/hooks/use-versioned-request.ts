import { useCallback, useEffect, useState } from 'react'
import { IDLE, type AsyncState, type Versioned } from '../lib/async-request'

interface Held<T> {
  modelId: string | null
  readAt: string | null
  async: AsyncState<T>
}

/** Asks for one model's data. A newer version of the same model replaces the older answer only once it has arrived. */
export function useVersionedRequest<T>(
  modelId: string | null,
  readAt: string | null,
  request: (modelId: string, signal: AbortSignal) => Promise<T>
): Versioned<T> & { reload: () => void } {
  const [held, setHeld] = useState<Held<T>>({ modelId: null, readAt: null, async: IDLE })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!modelId) {
      setHeld({ modelId, readAt, async: IDLE })
      return
    }
    const controller = new AbortController()
    const settle = (async: AsyncState<T>) => {
      if (!controller.signal.aborted) setHeld({ modelId, readAt, async })
    }
    const isNewer = (before: Held<T>) => before.modelId === modelId && before.readAt !== readAt && before.async.data !== null
    setHeld((before) => (isNewer(before) ? before : { modelId, readAt, async: { data: null, isLoading: true, error: null } }))
    request(modelId, controller.signal)
      .then((data) => settle({ data, isLoading: false, error: null }))
      .catch(() => {
        if (controller.signal.aborted) return
        setHeld((before) => (isNewer(before) ? before : { modelId, readAt, async: { data: null, isLoading: false, error: 'load-failed' } }))
      })
    return () => controller.abort()
  }, [modelId, readAt, request, tick])

  const current = held.modelId === modelId ? held : { readAt, async: IDLE }
  return { ...current.async, readAt: current.readAt, reload: useCallback(() => setTick((value) => value + 1), []) }
}
