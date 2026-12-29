import type { FileHandle } from 'node:fs/promises'

/** A file is read piece by piece, so that a plan of 400 MB costs what is looked at and no more. */
export interface Source {
  size: number
  read(position: number, length: number): Promise<Buffer>
}

export const sourceOf = (handle: FileHandle, size: number): Source => ({
  size,
  async read(position, length) {
    const wanted = Math.max(0, Math.min(length, size - position))
    const buffer = Buffer.alloc(wanted)
    let filled = 0
    while (filled < wanted) {
      const { bytesRead } = await handle.read(buffer, filled, wanted - filled, position + filled)
      if (bytesRead === 0) break
      filled += bytesRead
    }
    return buffer.subarray(0, filled)
  },
})

export class Unreadable extends Error {}
export class Locked extends Error {}

const MOST_WHOLE = 512 * 1024 * 1024

export function whole(source: Source): Promise<Buffer> {
  if (source.size > MOST_WHOLE) throw new Unreadable('too large to be read at once')
  return source.read(0, source.size)
}

/** What an extractor found. `null` for a page that shows something but holds no text, or could not be read. */
export type Pages = (string | null)[]

const windows = new TextDecoder('windows-1252')
const utf8 = new TextDecoder('utf-8', { fatal: true })

export const decodeWindows = (bytes: Uint8Array): string => windows.decode(bytes)

/** Text without a declared encoding: UTF-8 when it is that, otherwise what Windows wrote in the West. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return utf8.decode(bytes)
  } catch {
    return windows.decode(bytes)
  }
}
