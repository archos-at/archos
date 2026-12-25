import type { UnzipFileInfo } from 'fflate'

export const MAX_ZIP_ENTRIES = 2000

export const MAX_ZIP_UNPACKED_BYTES = 1024 * 1024 * 1024

const JUNK_SEGMENT = /^(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini|\._.*|~\$.*)$/i

export function safeSegments(entryName: string): string[] | null {
  const segments = entryName.replace(/\\/g, '/').split('/').filter((s) => s !== '' && s !== '.')
  if (segments.some((segment) => segment === '..')) return null
  return segments
}

export const isJunk = (segments: readonly string[]): boolean =>
  segments.some((segment) => JUNK_SEGMENT.test(segment))

export interface Admission {
  admit: (info: UnzipFileInfo) => boolean
  /** Bytes admitted for an archive whose own entries are admitted in its place. */
  release: (bytes: number) => void
  entries: () => number
  unpackedBytes: () => number
}

export function admission(): Admission {
  let entries = 0
  let unpackedBytes = 0
  const admit = (info: UnzipFileInfo): boolean => {
    if (info.name.endsWith('/')) return false
    const segments = safeSegments(info.name)
    if (!segments || segments.length === 0 || isJunk(segments)) return false
    entries += 1
    unpackedBytes += info.originalSize
    return entries <= MAX_ZIP_ENTRIES && unpackedBytes <= MAX_ZIP_UNPACKED_BYTES
  }
  const release = (bytes: number): void => {
    unpackedBytes -= bytes
  }
  return { admit, release, entries: () => entries, unpackedBytes: () => unpackedBytes }
}
