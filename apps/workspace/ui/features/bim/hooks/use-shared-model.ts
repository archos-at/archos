'use client'

import { useEffect, useState } from 'react'
import { listProjectModels } from '@/adapters/api/model-states-client'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'

/** The open model a file follows, asked again when its reader comes back from working on it; null for any other file. */
export function useSharedModel(projectId: string | null, documentId: string | null, readAt: string | null): CadSharedModelView | null {
  const [found, setFound] = useState<CadSharedModelView | null>(null)
  useEffect(() => {
    if (!projectId || !documentId) return
    const left = new AbortController()
    const load = (): void => {
      listProjectModels(projectId, left.signal).then(
        (models) => {
          if (!left.signal.aborted) setFound(models.find((one) => one.documentId === documentId) ?? null)
        },
        () => undefined
      )
    }
    load()
    window.addEventListener('focus', load, { signal: left.signal })
    return () => left.abort()
  }, [projectId, documentId, readAt])
  return found?.documentId === documentId ? found : null
}
