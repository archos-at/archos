'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { listProjectUploads, type UploadHistoryEntry, type UploadHistoryPage } from '@/adapters/api/upload-batches-client'

export type ProjectUploadsState =
  | { status: 'loading' }
  | {
      status: 'ready'
      uploads: UploadHistoryEntry[]
      nextCursor: string | null
      more: 'idle' | 'loading' | 'error'
    }
  | { status: 'error' }

/** What the server read of the history before the page was sent: its first page, or null where it could not be read. */
export type FirstUploads = UploadHistoryPage | null

const readyWith = ({ uploads, nextCursor }: UploadHistoryPage): ProjectUploadsState => ({ status: 'ready', uploads, nextCursor, more: 'idle' })
const stateOf = (first: FirstUploads | undefined): ProjectUploadsState =>
  first === undefined ? { status: 'loading' } : first === null ? { status: 'error' } : readyWith(first)

export function useProjectUploads(projectId: string, first?: FirstUploads): {
  state: ProjectUploadsState
  retry: () => void
  loadMore: () => void
} {
  const [state, setState] = useState<ProjectUploadsState>(() => stateOf(first))
  const [attempt, setAttempt] = useState(0)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    controllerRef.current = controller
    if (first !== undefined && attempt === 0) {
      setState(stateOf(first))
      return () => controller.abort()
    }
    setState({ status: 'loading' })
    listProjectUploads(projectId, { signal: controller.signal })
      .then((page) => setState(readyWith(page)))
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' })
      })
    return () => controller.abort()
  }, [projectId, attempt, first])

  const retry = useCallback(() => setAttempt((count) => count + 1), [])

  const loadMore = useCallback(() => {
    if (state.status !== 'ready' || !state.nextCursor || state.more === 'loading') return
    const controller = controllerRef.current
    const cursor = state.nextCursor
    setState({ ...state, more: 'loading' })
    listProjectUploads(projectId, { cursor, signal: controller?.signal })
      .then((page) =>
        setState((current) =>
          current.status === 'ready' && current.nextCursor === cursor
            ? { status: 'ready', uploads: [...current.uploads, ...page.uploads], nextCursor: page.nextCursor, more: 'idle' }
            : current
        )
      )
      .catch(() => {
        if (controller?.signal.aborted) return
        setState((current) => (current.status === 'ready' ? { ...current, more: 'error' } : current))
      })
  }, [projectId, state])

  return { state, retry, loadMore }
}
