'use client'

import { useEffect, useState } from 'react'
import { listModelStates, listProjectModels } from '@/adapters/api/model-states-client'
import type { CadStateView } from '@/lib/cad/states/state-wire'
import type { BimModelHeaderView } from '../lib/model-header'

const NONE: readonly CadStateView[] = []

/** The states a model had before the one on screen; none for a file that was exported by hand. */
export function useEarlierStates(model: BimModelHeaderView, projectId: string | null, wanted: boolean): readonly CadStateView[] {
  const [states, setStates] = useState<readonly CadStateView[]>(NONE)
  const { id, documentId } = model
  const asks = wanted && projectId !== null && model.newerVersion === null
  useEffect(() => {
    setStates(NONE)
    if (!asks) return
    const left = new AbortController()
    const load = async (): Promise<void> => {
      const shared = (await listProjectModels(projectId, left.signal)).find((one) => one.documentId === documentId)
      const [, ...earlier] = shared ? await listModelStates(projectId, shared.id, left.signal) : []
      if (!left.signal.aborted) setStates(earlier)
    }
    load().catch(() => undefined)
    return () => left.abort()
  }, [asks, projectId, documentId, id])
  return states
}
