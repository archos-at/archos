import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inject } from 'postject'
import { macSigner } from './node-binaries.mjs'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'

const NAME = 'NODE_SEA_BLOB'
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'
const identity = JSON.parse(readFileSync(new URL('../src/config/identity.json', import.meta.url), 'utf8'))
export const PRODUCT = identity.name
export const TITLE = `${PRODUCT} File Server`

export async function assemble({ system, node, blob, version, path }) {
  if (system === 'windows') return writeFileSync(path, windowsProgram(node, blob, version))
  writeFileSync(path, system === 'macos' ? withRoom(withoutSignature(node)) : node, { mode: 0o755 })
  await quietly(() => inject(path, NAME, blob, { sentinelFuse: FUSE, ...(system === 'macos' ? { machoSegmentName: 'NODE_SEA' } : {}) }))
  if (system !== 'macos') return
  refuseMoved(node, readFileSync(path))
  await signForMac(path)
}

async function quietly(work) {
  const { warn, error } = console
  Object.assign(console, { warn() {}, error() {} })
  try {
    await work()
  } finally {
    Object.assign(console, { warn, error })
  }
}

function windowsProgram(node, blob, version) {
  const image = NtExecutable.from(node, { ignoreCert: true })
  const resources = NtExecutableResource.from(image)
  for (const { type, id } of [...resources.entries]) if (type === 3 || type === 14) resources.removeResourceEntry(type, id)
  const icon = Data.IconFile.from(readFileSync(new URL('setup.ico', import.meta.url)))
  const LANGUAGE = 1033
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 1, LANGUAGE, icon.icons.map(({ data }) => data))
  const [major = 0, minor = 0, patch = 0, build = 0] = version.split('.').map(Number)
  resources.entries = resources.entries.filter(({ type }) => type !== 16)
  const info = Resource.VersionInfo.createEmpty()
  info.setFileVersion(major, minor, patch, build, LANGUAGE)
  info.setProductVersion(major, minor, patch, build, LANGUAGE)
  info.setStringValues(
    { lang: LANGUAGE, codepage: 1200 },
    {
      FileDescription: TITLE,
      ProductName: TITLE,
      CompanyName: identity.legalEntity,
      LegalCopyright: identity.legalEntity,
      OriginalFilename: 'file-server.exe',
      InternalName: 'file-server',
      FileVersion: version,
      ProductVersion: version,
    },
  )
  info.outputToResourceEntries(resources.entries)
  resources.replaceResourceEntry({ type: 10, id: NAME, lang: 0, codepage: 0, bin: toArrayBuffer(blob) })
  resources.outputResource(image, false, true)
  const program = Buffer.from(image.generate())
  const fuse = program.indexOf(`${FUSE}:0`)
  if (fuse < 0 || program.indexOf(`${FUSE}:0`, fuse + 1) >= 0) throw new Error('Node.js for Windows has not exactly one switch for an embedded program')
  program[fuse + FUSE.length + 1] = '1'.charCodeAt(0)
  return program
}

const toArrayBuffer = (buffer) => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)

const LC_SEGMENT_64 = 0x19
const LC_CODE_SIGNATURE = 0x1d
const SECTION_BYTES = 80
const SEGMENT_BYTES = 72
const SIGNATURE_BYTES = 16
const EMPTY_MEMORY = 0x1
const HEADER_BYTES = 32
const MAC_PAGE = 14

export function withoutSignature(original) {
  const program = Buffer.from(original)
  if (program.readUInt32LE(0) !== 0xfeedfacf) throw new Error('not a program for one kind of Mac')
  let [commands, size] = [program.readUInt32LE(16), program.readUInt32LE(20)]
  let linkedit = null
  for (let index = 0, at = HEADER_BYTES; index < commands; index += 1, at += program.readUInt32LE(at + 4)) {
    const command = program.readUInt32LE(at)
    if (command === LC_SEGMENT_64 && program.toString('latin1', at + 8, at + 24).startsWith('__LINKEDIT\0')) linkedit = at
    if (command !== LC_CODE_SIGNATURE) continue
    const own = program.readUInt32LE(at + 4)
    const start = program.readUInt32LE(at + 8)
    if (linkedit === null || start + program.readUInt32LE(at + 12) !== program.byteLength) throw new Error('the signature is not at the end')
    const end = HEADER_BYTES + size
    program.copyWithin(at, at + own, end)
    program.fill(0, end - own, end)
    program.writeUInt32LE(commands - 1, 16)
    program.writeUInt32LE(size - own, 20)
    program.writeBigUInt64LE(BigInt(start) - program.readBigUInt64LE(linkedit + 40), linkedit + 48)
    return program.subarray(0, start)
  }
  return program
}

function segmentsOf(program) {
  const segments = []
  for (let index = 0, at = HEADER_BYTES; index < program.readUInt32LE(16); index += 1, at += program.readUInt32LE(at + 4)) {
    if (program.readUInt32LE(at) !== LC_SEGMENT_64) continue
    const sections = Array.from({ length: program.readUInt32LE(at + 64) }, (_, section) => {
      const own = at + SEGMENT_BYTES + section * SECTION_BYTES
      return { at: own, name: program.toString('latin1', own, own + 32), address: program.readBigUInt64LE(own + 32), size: program.readBigUInt64LE(own + 40), onDisk: program.readUInt32LE(own + 48), kind: program.readUInt32LE(own + 64) & 0xff }
    })
    segments.push({ at, sections })
  }
  return segments
}

/** Where the head of the file is too short for one more segment, postject moves the whole program but not its table of what runs first, and an Intel Mac crashes. Describing the empty memory at its end once instead of twice makes the room. */
export function withRoom(original) {
  const segments = segmentsOf(original)
  const end = HEADER_BYTES + original.readUInt32LE(20)
  const first = Math.min(...segments.flatMap(({ sections }) => sections.flatMap(({ onDisk }) => (onDisk ? [onDisk] : []))))
  if (first - end >= SEGMENT_BYTES + SECTION_BYTES + SIGNATURE_BYTES) return original
  const segment = segments.findLast(({ sections }) => sections.length > 0)
  const [empty, last] = segment.sections.slice(-2)
  if (empty?.kind !== EMPTY_MEMORY || last?.kind !== EMPTY_MEMORY) throw new Error('Node.js for this Mac leaves no room for a program inside')
  const program = Buffer.from(original)
  program.writeBigUInt64LE(last.address + last.size - empty.address, empty.at + 40)
  program.copyWithin(last.at, last.at + SECTION_BYTES, end)
  program.fill(0, end - SECTION_BYTES, end)
  program.writeUInt32LE(program.readUInt32LE(segment.at + 4) - SECTION_BYTES, segment.at + 4)
  program.writeUInt32LE(segment.sections.length - 1, segment.at + 64)
  program.writeUInt32LE(program.readUInt32LE(20) - SECTION_BYTES, 20)
  return program
}

export function refuseMoved(original, assembled) {
  const now = new Map(segmentsOf(assembled).flatMap(({ sections }) => sections.map(({ name, address }) => [name, address])))
  for (const { name, address } of segmentsOf(original).flatMap(({ sections }) => sections))
    if (now.has(name) && now.get(name) !== address) throw new Error(`${name.replaceAll('\0', ' ').trim()} of Node.js was moved, and a Mac would crash at the start`)
}

/** What `lipo -create` does: one file with a program for each kind of Mac, which takes its own out of it. */
export function universal(programs) {
  const aligned = (size) => Math.ceil(size / 2 ** MAC_PAGE) * 2 ** MAC_PAGE
  const head = Buffer.alloc(aligned(1))
  head.writeUInt32BE(0xcafebabe, 0)
  head.writeUInt32BE(programs.length, 4)
  const parts = [head]
  let at = head.byteLength
  for (const [index, program] of programs.entries()) {
    const values = [program.readUInt32LE(4), program.readUInt32LE(8), at, program.byteLength, MAC_PAGE]
    for (const [place, value] of values.entries()) head.writeUInt32BE(value, 8 + (index * values.length + place) * 4)
    parts.push(program, Buffer.alloc(aligned(program.byteLength) - program.byteLength))
    at += aligned(program.byteLength)
  }
  return Buffer.concat(parts.slice(0, -1))
}

/** A Mac starts nothing unsigned. This signature only says that the file is whole; the release's own is put over it on a Mac. */
export async function signForMac(path) {
  const entitlements = fileURLToPath(new URL('macos-entitlements.plist', import.meta.url))
  if (process.platform === 'darwin') {
    execFileSync('codesign', ['--force', '--identifier', 'file-server', '--sign', '-', '--options', 'runtime', '--entitlements', entitlements, path], { stdio: 'inherit' })
    return
  }
  execFileSync(await macSigner(), ['sign', '--binary-identifier', 'file-server', '--code-signature-flags', 'runtime', '--entitlements-xml-file', entitlements, path], { stdio: ['ignore', 'ignore', 'pipe'] })
}
