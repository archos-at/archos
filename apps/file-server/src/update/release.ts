import { createHash, verify } from 'node:crypto'
import { z } from 'zod'
import contract from '../../../../contracts/file-server-release.json' with { type: 'json' }

export type ReleaseKeys = Readonly<Record<string, string>>
/** Nothing but these is ever trusted. Without one, this program never updates itself. */
export const PINNED_KEYS: ReleaseKeys = contract.keys

const SIGNATURE_BYTES = 64
const DOTTED = /^\d{1,9}(?:\.\d{1,9}){1,3}$/
const sha256 = z.string().regex(/^[0-9a-f]{64}$/)
const version = z.string().regex(DOTTED)
/** A bare name: it is put behind the release's own address and never names a folder. */
const bareName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/)

export const offerSchema = z.object({ version, url: z.url(), sha256, signature: z.base64() })
export type Offer = z.infer<typeof offerSchema>

const envelopeSchema = z.object({ keyId: z.string().min(1).max(100), payload: z.base64(), signature: z.base64() })

const artifactSchema = z.object({
  kind: z.string(),
  system: z.string(),
  arch: z.string().optional(),
  file: bareName,
  sha256,
  bytes: z.number().int().positive(),
})
export type Artifact = z.infer<typeof artifactSchema>
export const manifestSchema = z.object({ schema: z.literal(contract.schema), version, artifacts: z.array(artifactSchema).max(100) })
export type Manifest = z.infer<typeof manifestSchema>

/** Whatever is wrong with a release. Never shown to a person: the office keeps the version it has. */
export class Untrusted extends Error {}

export const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

export function laterThan(one: string, other: string): boolean {
  const [left, right] = [one, other].map((written) => written.split('.').map(Number)) as [number[], number[]]
  for (let place = 0; place < Math.max(left.length, right.length); place += 1) {
    const difference = (left[place] ?? 0) - (right[place] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return false
}

export type Envelope = z.infer<typeof envelopeSchema>

export function openEnvelope(written: unknown, keys: ReleaseKeys = PINNED_KEYS): { manifest: Manifest; payload: Buffer; envelope: Envelope } {
  const envelope = envelopeSchema.safeParse(written)
  if (!envelope.success) throw new Untrusted('envelope')
  const { keyId, payload: encoded, signature } = envelope.data
  const key = Object.hasOwn(keys, keyId) ? keys[keyId] : undefined
  if (!key) throw new Untrusted('key')
  const payload = Buffer.from(encoded, 'base64')
  const signed = Buffer.from(signature, 'base64')
  if (signed.byteLength !== SIGNATURE_BYTES || !verify('sha256', payload, { key, dsaEncoding: 'ieee-p1363' }, signed)) throw new Untrusted('signature')
  try {
    return { manifest: manifestSchema.parse(JSON.parse(payload.toString('utf8'))), payload, envelope: envelope.data }
  } catch {
    throw new Untrusted('manifest')
  }
}

const SYSTEMS: Partial<Record<NodeJS.Platform, string>> = { win32: 'windows', darwin: 'macos', linux: 'linux' }

interface Computer {
  platform?: NodeJS.Platform
  arch?: string
}

export function programIn({ artifacts }: Manifest, { platform = process.platform, arch = process.arch }: Computer = {}): Artifact {
  const program = artifacts.find((one) => one.kind === 'program' && one.system === SYSTEMS[platform] && one.arch === arch)
  if (!program) throw new Untrusted('system')
  return program
}

export function offeredProgram(offer: Offer, written: unknown, { keys = PINNED_KEYS, ...computer }: Computer & { keys?: ReleaseKeys } = {}): { program: Artifact; envelope: Envelope } {
  const { manifest, payload, envelope } = openEnvelope(written, keys)
  if (digest(payload) !== offer.sha256 || envelope.signature !== offer.signature || manifest.version !== offer.version) throw new Untrusted('offer')
  return { program: programIn(manifest, computer), envelope }
}
