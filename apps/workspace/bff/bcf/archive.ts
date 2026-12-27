import { Inflate } from 'fflate'
import { crc32 } from '@/lib/bim/zip'

export const MAX_BCF_ARCHIVE_BYTES = 64 * 1024 * 1024
export const MAX_BCF_ENTRIES = 2_500
export const MAX_BCF_UNPACKED_BYTES = 64 * 1024 * 1024
export const MAX_BCF_XML_MEMBER_BYTES = 4 * 1024 * 1024
const MAX_PATH_LENGTH = 255
const INFLATE_CHUNK = 4 * 1024

const XML_MEMBER = /\.(bcf|bcfv|bcfp|xml|version)$/i

export const BCF_ARCHIVE_REFUSALS = ['not_a_zip', 'too_many_entries', 'unsafe_path', 'too_large', 'encrypted', 'unsupported', 'corrupt'] as const
export type BcfArchiveRefusal = (typeof BCF_ARCHIVE_REFUSALS)[number]

export class BcfArchiveError extends Error {
  constructor(
    readonly reason: BcfArchiveRefusal,
    message: string
  ) {
    super(message)
    this.name = 'BcfArchiveError'
  }
}

const refuse = (reason: BcfArchiveRefusal, message: string): never => {
  throw new BcfArchiveError(reason, message)
}

interface Member {
  path: string
  method: number
  crc: number
  compressedSize: number
  size: number
  localOffset: number
  dataStart: number
}

export interface BcfArchive {
  readonly paths: readonly string[]
  has(path: string): boolean
  declaredSize(path: string): number | null
  read(path: string): Uint8Array | null
}

const EOCD = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50
const ZIP64_MARK = 0xffffffff

function findEndOfDirectory(view: DataView): number {
  const last = view.byteLength - 22
  const first = Math.max(0, last - 0xffff)
  for (let at = last; at >= first; at -= 1) {
    if (view.getUint32(at, true) === EOCD) return at
  }
  return refuse('not_a_zip', 'no end-of-central-directory record')
}

/** BCF's layout is two levels deep at most: `bcf.version`, `<topic guid>/markup.bcf`. */
export function safeMemberPath(name: string): string {
  if (name.length === 0 || name.length > MAX_PATH_LENGTH) refuse('unsafe_path', 'empty or overlong member name')
  if (/[\\\0:]/.test(name) || name.startsWith('/')) refuse('unsafe_path', `unsafe member name ${JSON.stringify(name)}`)
  const segments = name.replace(/\/$/, '').split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    refuse('unsafe_path', `member name climbs or is empty: ${JSON.stringify(name)}`)
  }
  if (segments.length > 2) refuse('unsafe_path', `member nested too deep: ${JSON.stringify(name)}`)
  return name
}

const decoder = new TextDecoder('utf-8', { fatal: false })

function readDirectory(bytes: Uint8Array, view: DataView): Member[] {
  const end = findEndOfDirectory(view)
  const count = view.getUint16(end + 10, true)
  const size = view.getUint32(end + 12, true)
  const offset = view.getUint32(end + 16, true)
  if (count === 0xffff || offset === ZIP64_MARK) refuse('unsupported', 'ZIP64 archives are not read')
  if (count > MAX_BCF_ENTRIES) refuse('too_many_entries', `${count} members`)
  if (offset + size > end) refuse('not_a_zip', 'central directory outside the archive')
  const members: Member[] = []
  let at = offset
  for (let index = 0; index < count; index += 1) {
    if (at + 46 > end || view.getUint32(at, true) !== CENTRAL) refuse('corrupt', 'bad central directory entry')
    const flags = view.getUint16(at + 8, true)
    const nameLength = view.getUint16(at + 28, true)
    const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    if (next > end) refuse('corrupt', 'central directory entry runs past its end')
    if (flags & 0x1) refuse('encrypted', 'an encrypted member')
    const compressedSize = view.getUint32(at + 20, true)
    const memberSize = view.getUint32(at + 24, true)
    const localOffset = view.getUint32(at + 42, true)
    if (compressedSize === ZIP64_MARK || memberSize === ZIP64_MARK || localOffset === ZIP64_MARK) {
      refuse('unsupported', 'ZIP64 members are not read')
    }
    if (localOffset + 30 > offset || view.getUint32(localOffset, true) !== LOCAL) refuse('corrupt', 'bad local header')
    const dataStart = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true)
    if (dataStart + compressedSize > offset) refuse('corrupt', 'member data runs into the central directory')
    members.push({
      path: safeMemberPath(decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))),
      method: view.getUint16(at + 10, true),
      crc: view.getUint32(at + 16, true),
      compressedSize,
      size: memberSize,
      localOffset,
      dataStart,
    })
    at = next
  }
  return members
}

/** The whole directory is admitted before a byte inflates: unique names, no shared bytes, declared sizes within bounds. */
function admit(members: readonly Member[]): void {
  const seen = new Set<string>()
  let total = 0
  for (const member of members) {
    const key = member.path.toLowerCase()
    if (seen.has(key)) refuse('unsafe_path', `the member ${JSON.stringify(member.path)} appears twice`)
    seen.add(key)
    if (member.method !== 0 && member.method !== 8) refuse('unsupported', `compression method ${member.method}`)
    if (XML_MEMBER.test(member.path) && member.size > MAX_BCF_XML_MEMBER_BYTES) refuse('too_large', `an XML part of ${member.size} bytes`)
    total += member.size
    if (total > MAX_BCF_UNPACKED_BYTES) refuse('too_large', 'the members together are too large')
  }
  const ranges = [...members].sort((a, b) => a.localOffset - b.localOffset)
  for (let index = 1; index < ranges.length; index += 1) {
    const before = ranges[index - 1]
    if (ranges[index].localOffset < before.dataStart + before.compressedSize) refuse('corrupt', 'two members share bytes')
  }
}

function inflateBounded(compressed: Uint8Array, declared: number): Uint8Array {
  const out = new Uint8Array(declared)
  let written = 0
  let ended = false
  const inflater = new Inflate((chunk, final) => {
    if (written + chunk.length > declared) refuse('too_large', 'a member inflates past its declared size')
    out.set(chunk, written)
    written += chunk.length
    if (final) ended = true
  })
  try {
    for (let at = 0; at < compressed.length; at += INFLATE_CHUNK) {
      const end = Math.min(at + INFLATE_CHUNK, compressed.length)
      inflater.push(compressed.subarray(at, end), end === compressed.length)
    }
    if (compressed.length === 0) inflater.push(new Uint8Array(0), true)
  } catch (error) {
    if (error instanceof BcfArchiveError) throw error
    refuse('corrupt', 'a member does not inflate')
  }
  if (!ended || written !== declared) refuse('corrupt', 'a member inflates to another size than it declared')
  return out
}

function memberBytes(bytes: Uint8Array, member: Member): Uint8Array {
  const compressed = bytes.subarray(member.dataStart, member.dataStart + member.compressedSize)
  if (member.method === 0 && member.compressedSize !== member.size) refuse('corrupt', 'a stored member with two sizes')
  const data = member.method === 0 ? compressed : inflateBounded(compressed, member.size)
  if (crc32(data) !== member.crc) refuse('corrupt', `CRC mismatch for ${member.path}`)
  return data
}

/** Admit or refuse the whole archive ({@link BcfArchiveError}); a member inflates only when read. */
export function openBcfArchive(bytes: Uint8Array): BcfArchive {
  if (bytes.length > MAX_BCF_ARCHIVE_BYTES) refuse('too_large', 'the archive is too large')
  if (bytes.length < 22) refuse('not_a_zip', 'too short for a ZIP archive')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const members = readDirectory(bytes, view)
  admit(members)
  const files = new Map(members.filter((member) => !member.path.endsWith('/')).map((member) => [member.path, member]))
  return {
    paths: [...files.keys()],
    has: (path) => files.has(path),
    declaredSize: (path) => files.get(path)?.size ?? null,
    read: (path) => {
      const member = files.get(path)
      return member ? memberBytes(bytes, member) : null
    },
  }
}
