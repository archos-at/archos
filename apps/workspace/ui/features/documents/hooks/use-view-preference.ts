'use client'

import { useCallback, useEffect, useState } from 'react'
import type { FileItem } from '../file-types'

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

export function useViewPreference(): readonly [FileView | null, (next: FileView) => void] {
  const [view, setView] = useState<FileView | null>(null)
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(VIEW_STORAGE_KEY)
      if (stored === 'cards' || stored === 'list') setView(stored)
    } catch {
      // Storage unavailable — the choice holds for this visit.
    }
  }, [])
  const select = useCallback((next: FileView) => {
    setView(next)
    try {
      window.localStorage.setItem(VIEW_STORAGE_KEY, next)
    } catch {
      // As above.
    }
  }, [])
  return [view, select] as const
}
