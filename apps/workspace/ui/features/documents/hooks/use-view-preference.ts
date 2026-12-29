'use client'

import { useCallback, useState, useSyncExternalStore } from 'react'
import type { FileItem } from '../file-types'
import { readStored, writeStored } from '../lib/stored-values'

export type FileView = 'cards' | 'list'

const VIEW_STORAGE_KEY = 'files.view'

export const LIST_VIEW_ABOVE = 50

const FIRST_FILES = 20

function mostlyPictures(files: readonly Pick<FileItem, 'contentType'>[]): boolean {
  const first = files.slice(0, FIRST_FILES)
  return first.filter((file) => file.contentType?.startsWith('image/')).length * 2 > first.length
}

export function fileViewFor(chosen: FileView | null, files: readonly Pick<FileItem, 'contentType'>[], phone: boolean): FileView {
  if (chosen) return chosen
  if (files.length > LIST_VIEW_ABOVE) return 'list'
  return phone && !mostlyPictures(files) ? 'list' : 'cards'
}

const storedView = (): FileView | null => {
  const stored = readStored(VIEW_STORAGE_KEY)
  return stored === 'cards' || stored === 'list' ? stored : null
}

const neverChanges = (): (() => void) => () => undefined

export function useViewPreference(): readonly [FileView | null, (next: FileView) => void] {
  const stored = useSyncExternalStore(neverChanges, storedView, () => null)
  const [chosen, setChosen] = useState<FileView | null>(null)
  const select = useCallback((next: FileView) => {
    setChosen(next)
    writeStored(VIEW_STORAGE_KEY, next)
  }, [])
  return [chosen ?? stored, select] as const
}
