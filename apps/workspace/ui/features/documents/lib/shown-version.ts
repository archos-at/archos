import { useState } from 'react'
import type { FileItem } from '../file-types'

type Shown = { id: string; hash: string | null; version: number }

export function nextShownVersion(shown: Shown, file: Pick<FileItem, 'id' | 'contentHash'>): Shown {
  const hash = file.contentHash ?? null
  if (shown.id === file.id && shown.hash === hash) return shown
  const newBytes = shown.id === file.id && shown.hash !== null && hash !== null
  return { id: file.id, hash, version: shown.version + (newBytes ? 1 : 0) }
}

export function useShownVersion(file: Pick<FileItem, 'id' | 'contentHash'>): number {
  const [shown, setShown] = useState<Shown>(() => ({ id: file.id, hash: file.contentHash ?? null, version: 0 }))
  const next = nextShownVersion(shown, file)
  if (next !== shown) setShown(next)
  return next.version
}
