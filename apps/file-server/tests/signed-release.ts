import { generateKeyPairSync, sign } from 'node:crypto'
import { chmodSync, writeFileSync } from 'node:fs'
import { digest } from '../src/update/release.ts'
import { folderFor, keepRelease, programOf } from '../src/update/versions.ts'

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
export const TEST_KEYS = { test: publicKey.export({ type: 'spki', format: 'pem' }) as string }

export function signedRelease(content: unknown) {
  const payload = Buffer.from(JSON.stringify(content))
  const signature = sign('sha256', payload, { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64')
  return { payload, envelope: { keyId: 'test', payload: payload.toString('base64'), signature } }
}

const SYSTEM = { win32: 'windows', darwin: 'macos' }[process.platform as string] ?? 'linux'

/** Puts a version into the data folder as the updater leaves it. */
export function fetchedVersion(dataFolder: string, version: string, program = `program ${version}`): string {
  const bytes = Buffer.from(program)
  folderFor(dataFolder, version)
  writeFileSync(programOf(dataFolder, version), bytes)
  chmodSync(programOf(dataFolder, version), 0o755)
  const artifact = { kind: 'program', system: SYSTEM, arch: process.arch, file: 'file-server', sha256: digest(bytes), bytes: bytes.byteLength }
  keepRelease(dataFolder, version, signedRelease({ schema: 1, version, artifacts: [artifact] }).envelope)
  return version
}
