import { useState } from 'react'
import { surfaceOf } from '@/lib/documents/file-surface'
import type { FileItem } from '../file-types'

type Shown = { id: string; hash: string | null; version: number }
type ShownFile = Pick<FileItem, 'id' | 'contentHash' | 'filename' | 'contentType'>

/** The model view holds the version a person looks at and offers the newer one itself. */
const holdsItsVersion = (file: ShownFile): boolean => surfaceOf(file).kind === 'model'

export function nextShownVersion(shown: Shown, file: ShownFile): Shown {
  const hash = file.contentHash ?? null
  if (shown.id === file.id && shown.hash === hash) return shown
  const newBytes = shown.id === file.id && shown.hash !== null && hash !== null && !holdsItsVersion(file)
  return { id: file.id, hash, version: shown.version + (newBytes ? 1 : 0) }
}

export function useShownVersion(file: ShownFile): number {
  const [shown, setShown] = useState<Shown>(() => ({ id: file.id, hash: file.contentHash ?? null, version: 0 }))
  const next = nextShownVersion(shown, file)
  if (next !== shown) setShown(next)
  return next.version
}
