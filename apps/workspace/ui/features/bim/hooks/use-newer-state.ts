'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useShelfLive } from '@/features/realtime/use-shelf-live'
import type { FiledState } from '@/lib/bim/types'
import type { LiveShelf } from '@/lib/documents/shelf-live-events'
import { getJson } from '../lib/async-request'
import type { BimModelHeaderView } from '../lib/model-header'

type Listed = Pick<BimModelHeaderView, 'documentId' | 'status' | 'filed'>

export interface NewerState {
  filed: FiledState
  /** Read and ready to be shown. */
  ready: boolean
}

/** A state filed after the one on the page. It is told, never swapped in under the reader. */
export function useNewerState(projectId: string | null, model: Listed | null): NewerState | null {
  const [latest, setLatest] = useState<Listed | null>(null)
  const documentId = model?.filed ? model.documentId : null
  const asked = useRef(0)
  const look = useCallback(() => {
    if (!projectId || !documentId) return
    const mine = ++asked.current
    getJson<{ models: Listed[] }>(`/api/projects/${encodeURIComponent(projectId)}/bim/models`)
      .then(({ models }) => {
        if (mine === asked.current) setLatest(models.find((one) => one.documentId === documentId) ?? null)
      })
      .catch(() => undefined)
  }, [projectId, documentId])
  const shelf = useMemo<LiveShelf | null>(() => (projectId ? { kind: 'project', projectId } : null), [projectId])
  useShelfLive(shelf, look, { enabled: documentId !== null })
  useEffect(() => {
    const seen = (): void => {
      if (document.visibilityState === 'visible') look()
    }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [look])

  if (!model?.filed || latest?.documentId !== model.documentId || !latest.filed) return null
  return latest.filed.version > model.filed.version ? { filed: latest.filed, ready: latest.status === 'ready' } : null
}

/** A model keeps its id from state to state, so its drawing and elements are read again when the state changes. */
export function useDrawnState(modelId: string | null, version: number | null, readAgain: () => void): void {
  const drawn = useRef({ modelId, version })
  const read = useRef(readAgain)
  useEffect(() => {
    read.current = readAgain
  }, [readAgain])
  useEffect(() => {
    const before = drawn.current
    drawn.current = { modelId, version }
    if (modelId !== null && before.modelId === modelId && before.version !== version) read.current()
  }, [modelId, version])
}
