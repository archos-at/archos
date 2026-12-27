import { strToU8, zipSync, type Zippable } from 'fflate'

const MAX_ENTRY_BYTES = 0xffffffff
const MAX_ENTRIES = 0xffff

/** Always the same date, so the same entries are the same bytes. */
const WRITTEN_AT = new Date(1980, 0, 1)

export interface ZipEntry {
  path: string
  content: string | Uint8Array
}

const DOS_DIRECTORY = 0x10

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

export function createZip(entries: readonly ZipEntry[]): Uint8Array {
  if (entries.length > MAX_ENTRIES) {
    throw new Error(`Cannot write ${entries.length} zip entries; the format caps at ${MAX_ENTRIES}`)
  }
  const files: Zippable = {}
  for (const { path, content } of entries) {
    if (path === '' || path.startsWith('/') || path.includes('\\') || path.split('/').includes('..')) {
      throw new Error(`Invalid zip entry path: ${JSON.stringify(path)}`)
    }
    if (Object.hasOwn(files, path)) throw new Error(`Duplicate zip entry path: ${path}`)
    const data = typeof content === 'string' ? strToU8(content) : content
    if (data.length > MAX_ENTRY_BYTES) throw new Error(`Zip entry ${path} is too large for a non-zip64 archive`)
    files[path] = [data, path.endsWith('/') ? { attrs: DOS_DIRECTORY } : {}]
  }
  return zipSync(files, { level: 0, mtime: WRITTEN_AT })
}
