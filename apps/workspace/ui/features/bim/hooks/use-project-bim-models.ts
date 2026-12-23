'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShelfLive } from '@/features/realtime/use-shelf-live'
import type { LiveShelf } from '@/lib/documents/shelf-live-events'
import { getJson, IDLE, isRefusal, type AsyncState } from '../lib/async-request'
import { isBeingRead, type BimModelHeaderView } from '../lib/model-header'

export const EXTRACTION_FALLBACK_POLL_MS = 60_000

const modelsInFlight = new Map<string, Promise<{ models: BimModelHeaderView[] }>>()

function fetchProjectModels(projectId: string): Promise<{ models: BimModelHeaderView[] }> {
  const existing = modelsInFlight.get(projectId)
  if (existing) return existing
  const request = getJson<{ models: BimModelHeaderView[] }>(
    `/api/projects/${projectId}/bim/models?detail=full`
  ).finally(() => {
    modelsInFlight.delete(projectId)
  })
  modelsInFlight.set(projectId, request)
  return request
}

/** `follow`: also hears of a new version of a model that is on screen, not only of one still being read. */
export function useProjectBimModels(projectId: string | null, { follow = false }: { follow?: boolean } = {}): AsyncState<BimModelHeaderView[]> & {
  reload: () => void
} {
  const [state, setState] = useState<AsyncState<BimModelHeaderView[]>>(IDLE)
  const [tick, setTick] = useState(0)
  const shownFor = useRef<string | null>(null)
  const [extracting, setExtracting] = useState(false)

  useEffect(() => {
    if (!projectId) {
      shownFor.current = null
      setState(IDLE)
      setExtracting(false)
      return
    }
    let cancelled = false
    if (shownFor.current !== projectId) setExtracting(false)
    const carryOver = shownFor.current === projectId
    shownFor.current = projectId
    setState((previous) => ({
      data: carryOver ? previous.data : null,
      isLoading: true,
      error: null,
    }))
    fetchProjectModels(projectId)
      .then((body) => {
        if (cancelled) return
        setState({ data: body.models, isLoading: false, error: null })
        setExtracting(body.models.some(isBeingRead))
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
  }, [projectId, tick])

  const reload = useCallback(() => setTick((value) => value + 1), [])
  const shelf = useMemo<LiveShelf | null>(() => (projectId ? { kind: 'project', projectId } : null), [projectId])
  useShelfLive(shelf, reload, { enabled: follow || extracting })
  useEffect(() => {
    if (!extracting) return
    const timer = setInterval(reload, EXTRACTION_FALLBACK_POLL_MS)
    return () => clearInterval(timer)
  }, [extracting, reload])

  return { ...state, reload }
}
