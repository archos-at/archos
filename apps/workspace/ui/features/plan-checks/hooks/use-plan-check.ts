'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { planCheckClient, PlanCheckRequestError, type PlanCheckClient } from '@/lib/plan-checks/client'
import type { PlanCheckView, UpdatePlanCheckRequest } from '@/lib/plan-checks/wire'
import { errorKeyOf } from '../lib/findings'

/** How often a running check is read again while its page is visible. */
export const RUNNING_REFRESH_MS = 4_000

export type PlanCheckLoad =
  | { state: 'loading' }
  | { state: 'missing' }
  | { state: 'error' }
  | { state: 'ready'; check: PlanCheckView }

export interface PlanCheckHandle {
  load: PlanCheckLoad
  busy: 'start' | 'cancel' | 'save' | null
  errorKey: string | null
  reload: () => Promise<void>
  start: () => Promise<PlanCheckView | null>
  cancel: () => Promise<void>
  save: (patch: UpdatePlanCheckRequest) => Promise<boolean>
  clearError: () => void
}

export function usePlanCheck(
  projectId: string,
  checkId: string,
  options: { initial?: PlanCheckView | null; client?: PlanCheckClient } = {}
): PlanCheckHandle {
  const client = useMemo(() => options.client ?? planCheckClient(), [options.client])
  const [load, setLoad] = useState<PlanCheckLoad>(options.initial ? { state: 'ready', check: options.initial } : { state: 'loading' })
  const [busy, setBusy] = useState<PlanCheckHandle['busy']>(null)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const alive = useRef(true)
  const startedWith = useRef(options.initial ?? null)

  const reload = useCallback(async () => {
    try {
      const check = await client.get(projectId, checkId)
      if (alive.current) setLoad({ state: 'ready', check })
    } catch (error) {
      if (!alive.current) return
      const missing = error instanceof PlanCheckRequestError && (error.status === 404 || error.status === 403)
      setLoad((previous) => (previous.state === 'ready' && !missing ? previous : { state: missing ? 'missing' : 'error' }))
    }
  }, [client, projectId, checkId])

  useEffect(() => {
    alive.current = true
    if (!startedWith.current) void reload()
    return () => {
      alive.current = false
    }
  }, [reload])

  const running = load.state === 'ready' && load.check.status === 'running'
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, RUNNING_REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [running, reload])

  const act = useCallback(
    async <T,>(kind: NonNullable<PlanCheckHandle['busy']>, run: () => Promise<T>): Promise<T | null> => {
      setBusy(kind)
      setErrorKey(null)
      try {
        return await run()
      } catch (error) {
        setErrorKey(errorKeyOf(error))
        if (error instanceof PlanCheckRequestError && error.status === 409) await reload()
        return null
      } finally {
        if (alive.current) setBusy(null)
      }
    },
    [reload]
  )

  const settle = (check: PlanCheckView | null) => {
    if (check && alive.current) setLoad({ state: 'ready', check })
    return check
  }

  return {
    load,
    busy,
    errorKey,
    reload,
    start: async () => settle(await act('start', () => client.start(projectId, checkId))),
    cancel: async () => {
      settle(await act('cancel', () => client.cancel(projectId, checkId)))
    },
    save: async (patch) => settle(await act('save', () => client.update(projectId, checkId, patch))) !== null,
    clearError: () => setErrorKey(null),
  }
}
