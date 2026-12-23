'use client'

import { useEffect } from 'react'
import type { ChangeOnCard } from '../lib/change-decision'
import type { CadProblem } from '../lib/client'
import { useCadClient } from './client-context'
import { changeMovedOn, useMarkMovedOn } from './moved-on'
import { useCadEvents } from './use-cad-events'
import { useLiveResource } from './use-live-resource'

const SETTLE_POLL_MS = 5_000

export interface CadChangeState {
  change: ChangeOnCard | null
  problem: CadProblem | null
  reload: () => Promise<void>
}

const isWritten = (change: ChangeOnCard | null): boolean =>
  change?.status === 'applying' || change?.status === 'applied'

export function useCadChange(projectId: string | null, changeId: string | null): CadChangeState {
  const client = useCadClient()
  const key = projectId && changeId ? `${projectId}:${changeId}` : null
  const { data, problem, reload } = useLiveResource(key, (signal) =>
    client.change(projectId ?? '', changeId ?? '', signal)
  )
  useCadEvents(
    (event) => {
      if (event.kind === 'cad.change' && event.changeId === changeId) void reload()
      if (event.kind === 'cad.connection' && isWritten(data)) void reload()
    },
    () => void reload()
  )
  useMarkMovedOn('changes', changeId, data !== null && changeMovedOn(data))
  const unsettled = data?.status === 'applying' || data?.outcome?.zonesFollow === true
  useEffect(() => {
    if (!unsettled) return
    const timer = setInterval(() => void reload(), SETTLE_POLL_MS)
    return () => clearInterval(timer)
  }, [unsettled, reload])
  return { change: data, problem, reload }
}
