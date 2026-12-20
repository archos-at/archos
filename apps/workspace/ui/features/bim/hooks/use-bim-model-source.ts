'use client'

import { useCallback, useEffect, useState } from 'react'
import { getJson, IDLE, type AsyncState } from '../lib/async-request'

export function useBimModelSource(
  modelId: string | null,
  enabled: boolean
): AsyncState<string> & { reload: () => void } {
  const [state, setState] = useState<{ for: string | null; async: AsyncState<string> }>({ for: null, async: IDLE })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!modelId || !enabled) {
      setState({ for: modelId, async: IDLE })
      return
    }
    let cancelled = false
    setState({ for: modelId, async: { data: null, isLoading: true, error: null } })
    getJson<{ url: string }>(`/api/bim/models/${modelId}/source`)
      .then((body) => {
        if (!cancelled) setState({ for: modelId, async: { data: body.url, isLoading: false, error: null } })
      })
      .catch(() => {
        if (!cancelled) setState({ for: modelId, async: { data: null, isLoading: false, error: 'load-failed' } })
      })
    return () => {
      cancelled = true
    }
  }, [modelId, enabled, tick])

  const current = state.for === modelId ? state.async : IDLE
  return { ...current, reload: useCallback(() => setTick((value) => value + 1), []) }
}
