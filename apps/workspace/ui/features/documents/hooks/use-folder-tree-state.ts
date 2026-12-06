'use client'

import { useCallback, useEffect, useState } from 'react'
import type { FolderItem } from '../file-types'
import { folderAncestorIds } from '../lib/folder-tree-rows'

const EXPANDED_PREFIX = 'files.tree.expanded:'
const SHOWN_KEY = 'files.tree.shown'

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    return
  }
}

function parseIds(raw: string | null): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export interface FolderTreeExpansion {
  expanded: ReadonlySet<string>
  expand: (id: string) => void
  collapse: (id: string) => void
  toggle: (id: string) => void
}

export function useFolderTreeExpansion(
  shelfKey: string,
  folders: readonly FolderItem[],
  currentFolderId: string | null
): FolderTreeExpansion {
  const storageKey = `${EXPANDED_PREFIX}${shelfKey}`
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const [loadedFor, setLoadedFor] = useState<string | null>(null)

  useEffect(() => {
    setExpanded((before) => new Set([...before, ...parseIds(readStored(storageKey))]))
    setLoadedFor(storageKey)
  }, [storageKey])

  const change = useCallback(
    (update: (before: ReadonlySet<string>) => ReadonlySet<string>) => {
      setExpanded((before) => {
        const next = update(before)
        if (next !== before) writeStored(storageKey, JSON.stringify([...next]))
        return next
      })
    },
    [storageKey]
  )

  const ancestorKey = folderAncestorIds(folders, currentFolderId).join('/')
  useEffect(() => {
    if (loadedFor !== storageKey || ancestorKey === '') return
    const ancestors = ancestorKey.split('/')
    change((before) => (ancestors.every((id) => before.has(id)) ? before : new Set([...before, ...ancestors])))
  }, [ancestorKey, loadedFor, storageKey, change])

  const expand = useCallback((id: string) => change((before) => (before.has(id) ? before : new Set(before).add(id))), [change])
  const collapse = useCallback(
    (id: string) =>
      change((before) => {
        if (!before.has(id)) return before
        const next = new Set(before)
        next.delete(id)
        return next
      }),
    [change]
  )
  const toggle = useCallback(
    (id: string) => change((before) => {
      const next = new Set(before)
      if (!next.delete(id)) next.add(id)
      return next
    }),
    [change]
  )
  return { expanded, expand, collapse, toggle }
}

export function useFolderTreeShown(): readonly [boolean, (next: boolean) => void] {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (readStored(SHOWN_KEY) === 'shown') setShown(true)
  }, [])
  const choose = useCallback((next: boolean) => {
    setShown(next)
    writeStored(SHOWN_KEY, next ? 'shown' : 'hidden')
  }, [])
  return [shown, choose] as const
}
