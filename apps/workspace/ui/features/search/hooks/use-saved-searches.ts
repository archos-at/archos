'use client'

import { UNDO_MS } from '@/components/ui/undo-toast'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useUndoableArchive } from '@/hooks/use-undoable-archive'
import {
  SavedSearchError,
  createSavedSearch,
  deleteSavedSearch,
  listSavedSearches,
  updateSavedSearch,
  type SavedSearchDraft,
  type SavedSearchView,
} from '@/lib/search/saved-search-client'
import { captureSavedSearchCreated } from '../lib/search-telemetry'


export interface SavedSearches {
  items: SavedSearchView[] | null
  failed: boolean
  save: (draft: SavedSearchDraft) => Promise<SavedSearchView | null>
  toggleShare: (item: SavedSearchView) => Promise<boolean>
  rename: (item: SavedSearchView, name: string) => Promise<SavedSearchRenameOutcome>
  remove: (item: SavedSearchView) => void
  undoRemove: (item: SavedSearchView) => void
}

export type SavedSearchRenameOutcome = 'renamed' | 'taken' | 'failed'

export interface SavedSearchesOptions {
  onRemoveFailed?: () => void
  onUndoFailed?: () => void
  undoMs?: number
}

export function useSavedSearches({ onRemoveFailed, onUndoFailed, undoMs = UNDO_MS }: SavedSearchesOptions = {}): SavedSearches {
  const [items, setItems] = useState<SavedSearchView[] | null>(null)
  const [failed, setFailed] = useState(false)
  const failedRef = useRef(onRemoveFailed)
  const undoFailedRef = useRef(onUndoFailed)
  useEffect(() => {
    failedRef.current = onRemoveFailed
    undoFailedRef.current = onUndoFailed
  }, [onRemoveFailed, onUndoFailed])

  useEffect(() => {
    let cancelled = false
    listSavedSearches()
      .then((list) => {
        if (!cancelled) setItems(list)
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const removed = useRef(new Map<string, SavedSearchView>())
  const commitDelete = useCallback(async (id: string): Promise<boolean> => {
    try {
      await deleteSavedSearch(id)
      setItems((list) => (list ?? []).filter((entry) => entry.id !== id))
      return true
    } catch {
      failedRef.current?.()
      return false
    }
  }, [])
  const createAgain = useCallback(async (id: string): Promise<void> => {
    const item = removed.current.get(id)
    if (!item) return
    try {
      const { name, scope, query, shared } = item
      const created = await createSavedSearch({ name, scope, query, shared })
      setItems((list) => [created, ...(list ?? [])])
    } catch {
      undoFailedRef.current?.()
    }
  }, [])
  const deleting = useUndoableArchive(commitDelete, { delayMs: undoMs, takeBack: createAgain })

  const save = useCallback(async (draft: SavedSearchDraft) => {
    try {
      const created = await createSavedSearch(draft)
      captureSavedSearchCreated(created)
      setItems((list) => [created, ...(list ?? [])])
      setFailed(false)
      return created
    } catch {
      return null
    }
  }, [])

  const toggleShare = useCallback(async (item: SavedSearchView) => {
    const shared = !item.shared
    setItems((list) => (list ?? []).map((entry) => (entry.id === item.id ? { ...entry, shared } : entry)))
    try {
      await updateSavedSearch(item.id, { shared })
      return true
    } catch {
      setItems((list) => (list ?? []).map((entry) => (entry.id === item.id ? { ...entry, shared: item.shared } : entry)))
      return false
    }
  }, [])

  const rename = useCallback(async (item: SavedSearchView, name: string): Promise<SavedSearchRenameOutcome> => {
    try {
      await updateSavedSearch(item.id, { name })
      setItems((list) => (list ?? []).map((entry) => (entry.id === item.id ? { ...entry, name } : entry)))
      return 'renamed'
    } catch (error) {
      return error instanceof SavedSearchError && error.status === 409 ? 'taken' : 'failed'
    }
  }, [])

  const { request, undo, pendingIds } = deleting
  const remove = useCallback(
    (item: SavedSearchView) => {
      removed.current.set(item.id, item)
      request(item.id)
    },
    [request]
  )
  const undoRemove = useCallback((item: SavedSearchView) => undo(item.id), [undo])
  const visible = useMemo(() => (items === null ? null : items.filter((entry) => !pendingIds.has(entry.id))), [items, pendingIds])

  return { items: visible, failed, save, toggleShare, rename, remove, undoRemove }
}
