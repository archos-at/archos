import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inject } from 'postject'
import { macSigner } from './node-binaries.mjs'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'

const NAME = 'NODE_SEA_BLOB'
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'
const identity = JSON.parse(readFileSync(new URL('../src/config/identity.json', import.meta.url), 'utf8'))
export const TITLE = `${identity.name} File Server`

export async function assemble({ system, node, blob, version, path }) {
  if (system === 'windows') return writeFileSync(path, windowsProgram(node, blob, version))
  writeFileSync(path, system === 'macos' ? withoutSignature(node) : node, { mode: 0o755 })
  await quietly(() => inject(path, NAME, blob, { sentinelFuse: FUSE, ...(system === 'macos' ? { machoSegmentName: 'NODE_SEA' } : {}) }))
  if (system === 'macos') await signForMac(path)
}

/** postject warns about names of ELF notes it added itself. */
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
const HEADER_BYTES = 32

/** What `codesign --remove-signature` does: the signature would no longer fit once the program is inside. */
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

/** A Mac starts nothing unsigned. Without an identity the signature only says that the file is whole. */
export async function signForMac(path) {
  const entitlements = fileURLToPath(new URL('macos-entitlements.plist', import.meta.url))
  if (process.platform === 'darwin') {
    const identityName = process.env.MACOS_SIGNING_IDENTITY || '-'
    execFileSync('codesign', ['--force', '--identifier', 'file-server', '--sign', identityName, '--options', 'runtime', '--entitlements', entitlements, ...(identityName === '-' ? [] : ['--timestamp']), path], { stdio: 'inherit' })
    return
  }
  execFileSync(await macSigner(), ['sign', '--binary-identifier', 'file-server', '--code-signature-flags', 'runtime', '--entitlements-xml-file', entitlements, path], { stdio: ['ignore', 'ignore', 'pipe'] })
}
