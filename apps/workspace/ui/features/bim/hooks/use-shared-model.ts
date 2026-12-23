'use client'

import { useEffect, useState } from 'react'
import { listProjectModels } from '@/adapters/api/model-states-client'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'

const ASKED_EVERY_MS = 30_000

interface SharedModel {
  shared: CadSharedModelView | null
  replace: (next: CadSharedModelView | null) => void
}

/** The open model a file follows, asked again when its reader comes back and while they look; null for any other file. */
export function useSharedModel(projectId: string | null, documentId: string | null, readAt: string | null): SharedModel {
  const [found, setFound] = useState<CadSharedModelView | null>(null)
  useEffect(() => {
    if (!projectId || !documentId) return
    const left = new AbortController()
    let again: ReturnType<typeof setInterval> | undefined
    const load = (): void => {
      listProjectModels(projectId, left.signal).then(
        (models) => {
          if (left.signal.aborted) return
          const followed = models.find((one) => one.documentId === documentId) ?? null
          setFound(followed)
          if (followed) again ??= setInterval(loadWhenSeen, ASKED_EVERY_MS)
        },
        () => undefined
      )
    }
    const loadWhenSeen = (): void => {
      if (document.visibilityState === 'visible') load()
    }
    load()
    window.addEventListener('focus', load, { signal: left.signal })
    return () => {
      clearInterval(again)
      left.abort()
    }
  }, [projectId, documentId, readAt])
  return { shared: found?.documentId === documentId ? found : null, replace: setFound }
}
