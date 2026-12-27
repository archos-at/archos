'use client'

import { useEffect, useState } from 'react'
import { listProjectModels } from '@/adapters/api/model-states-client'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'

const ASKED_EVERY_MS = 30_000

interface SharedModel {
  shared: CadSharedModelView | null
  /** Whether the project has been asked, so that null means: this file follows no model. */
  known: boolean
  /** What a switch answered, for every place on the page that shows this model. */
  tell: (next: CadSharedModelView) => void
}

const readers = new Set<(next: CadSharedModelView) => void>()
const tell = (next: CadSharedModelView): void => readers.forEach((take) => take(next))

/** The open model a file follows, asked again when its reader comes back and while they look; null for any other file. */
export function useSharedModel(projectId: string | null, documentId: string | null, readAt: string | null): SharedModel {
  const [found, setFound] = useState<CadSharedModelView | null>(null)
  const [askedFor, setAskedFor] = useState<string | null>(null)
  useEffect(() => {
    if (!projectId || !documentId) return
    const left = new AbortController()
    const take = (next: CadSharedModelView): void => {
      if (next.documentId === documentId) setFound(next)
    }
    readers.add(take)
    let again: ReturnType<typeof setInterval> | undefined
    const load = (): void => {
      listProjectModels(projectId, left.signal).then(
        (models) => {
          if (left.signal.aborted) return
          const followed = models.find((one) => one.documentId === documentId) ?? null
          setFound(followed)
          setAskedFor(documentId)
          if (followed) again ??= setInterval(loadWhenSeen, ASKED_EVERY_MS)
        },
        () => {
          if (!left.signal.aborted) setAskedFor(documentId)
        }
      )
    }
    const loadWhenSeen = (): void => {
      if (document.visibilityState === 'visible') load()
    }
    load()
    window.addEventListener('focus', load, { signal: left.signal })
    return () => {
      readers.delete(take)
      clearInterval(again)
      left.abort()
    }
  }, [projectId, documentId, readAt])
  return {
    shared: found?.documentId === documentId ? found : null,
    known: !projectId || !documentId || askedFor === documentId,
    tell,
  }
}
