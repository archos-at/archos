'use client'

import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_FILE_SORT, type FileSort, type FileSortKey } from '../lib/file-sort'
import { readStored, writeStored } from '../lib/stored-values'

const SORT_STORAGE_KEY = 'files.sort'
const REMEMBERED_KEYS: readonly FileSortKey[] = ['name', 'status', 'size', 'added', 'edited', 'type']

export function storedSortOf(raw: string | null): FileSort | null {
  if (!raw) return null
  const [key, direction] = raw.split(':')
  if (!REMEMBERED_KEYS.includes(key as FileSortKey)) return null
  if (direction !== 'asc' && direction !== 'desc') return null
  return { key: key as FileSortKey, direction }
}

export function useSortPreference(): readonly [FileSort, (next: FileSort) => void] {
  const [sort, setSort] = useState<FileSort>(DEFAULT_FILE_SORT)
  useEffect(() => {
    const stored = storedSortOf(readStored(SORT_STORAGE_KEY))
    if (stored) setSort(stored)
  }, [])
  const select = useCallback((next: FileSort) => {
    setSort(next)
    if (REMEMBERED_KEYS.includes(next.key)) writeStored(SORT_STORAGE_KEY, `${next.key}:${next.direction}`)
  }, [])
  return [sort, select] as const
}
