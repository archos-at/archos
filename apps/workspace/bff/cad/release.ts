import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { getCached } from '@/lib/cache'
import { CAD_RELEASE_KEYS } from './release-keys'
import { CAD_SYSTEMS, type CadSystem } from './setup-wire'
import { DOTTED_VERSION, type CadReleaseEnvelope } from './update-wire'

export const CAD_RELEASE_URL = 'CAD_RELEASE_URL'
const RELEASE_SECONDS = 5 * 60
const UNREACHABLE_SECONDS = 60
const FETCH_MS = 10_000
const MOST_RELEASE_BYTES = 256 * 1024
const SIGNATURE_BYTES = 64

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
const envelopeSchema = z.object({
  keyId: z.string().min(1).max(100),
  payload: z.string().min(4).max(MOST_RELEASE_BYTES).regex(BASE64),
  signature: z.string().min(4).max(200).regex(BASE64),
})

const artifactSchema = z.object({
  kind: z.enum(['installer', 'connector']),
  system: z.enum(CAD_SYSTEMS),
  file: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
})
const manifestSchema = z.object({
  schema: z.literal(1),
  version: z.string().regex(DOTTED_VERSION),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  publishedAt: z.iso.datetime({ offset: true }),
  addonPipe: z.number().int().positive(),
  artifacts: z.array(artifactSchema).min(1).max(20),
})
export type CadReleaseManifest = z.infer<typeof manifestSchema>
export type CadReleaseKind = CadReleaseManifest['artifacts'][number]['kind']

export interface CadReleaseFile {
  kind: CadReleaseKind
  system: CadSystem
  file: string
  sha256: string
  bytes: number
  address: string
}

export interface CadRelease {
  envelope: CadReleaseEnvelope
  manifest: CadReleaseManifest
  files: CadReleaseFile[]
}

const bytesOf = (base64: string): Uint8Array<ArrayBuffer> => new Uint8Array(Buffer.from(base64, 'base64'))

function publicKeyBytes(pem: string): Uint8Array<ArrayBuffer> {
  return bytesOf(pem.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '').replace(/\s+/g, ''))
}

/** The manifest an envelope carries, only when its key is pinned and its signature (ECDSA P-256, SHA-256, r‖s) holds. */
export async function verifiedManifest(envelope: unknown, keys: Readonly<Record<string, string>> = CAD_RELEASE_KEYS): Promise<CadReleaseManifest | null> {
  const parsed = envelopeSchema.safeParse(envelope)
  const pem = parsed.success && Object.hasOwn(keys, parsed.data.keyId) ? keys[parsed.data.keyId] : undefined
  if (!parsed.success || pem === undefined) return null
  const signature = bytesOf(parsed.data.signature)
  if (signature.length !== SIGNATURE_BYTES) return null
  const payload = bytesOf(parsed.data.payload)
  try {
    const key = await crypto.subtle.importKey('spki', publicKeyBytes(pem), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, payload))) return null
    return manifestSchema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload))).data ?? null
  } catch {
    return null
  }
}

export function releaseAddress(env: NodeJS.ProcessEnv): URL | null {
  const given = env[CAD_RELEASE_URL]?.trim() ?? ''
  if (!URL.canParse(given)) return null
  const address = new URL(given)
  return address.protocol === 'https:' && !address.username && !address.password ? address : null
}

async function fetchEnvelope(address: URL, fetcher: typeof fetch): Promise<CadReleaseEnvelope | null> {
  try {
    const response = await fetcher(address, { signal: AbortSignal.timeout(FETCH_MS), headers: { accept: 'application/json' }, cache: 'no-store' })
    const body = response.ok ? await response.arrayBuffer() : null
    if (body === null || body.byteLength > MOST_RELEASE_BYTES) return null
    return envelopeSchema.safeParse(JSON.parse(new TextDecoder().decode(body))).data ?? null
  } catch {
    return null
  }
}

export interface ReleaseSource {
  env?: NodeJS.ProcessEnv
  keys?: Readonly<Record<string, string>>
  fetcher?: typeof fetch
}

/** The release `CAD_RELEASE_URL` names, fetched at most every few minutes and verified on every read; none when unset, unreachable or not genuine. */
export async function currentRelease({ env = process.env, keys = CAD_RELEASE_KEYS, fetcher = fetch }: ReleaseSource = {}): Promise<CadRelease | null> {
  const address = releaseAddress(env)
  if (address === null) return null
  const key = `cad:release:${createHash('sha256').update(address.href).digest('hex')}`
  const envelope = await getCached(key, RELEASE_SECONDS * 1000, () => fetchEnvelope(address, fetcher), { negativeTtlMs: UNREACHABLE_SECONDS * 1000 })
  const manifest = envelope ? await verifiedManifest(envelope, keys) : null
  if (!envelope || !manifest) return null
  const files = manifest.artifacts.map((artifact) => ({ ...artifact, address: new URL(artifact.file, address).href }))
  return { envelope, manifest, files }
}

export const fileOf = (release: CadRelease, kind: CadReleaseKind, system: string | null): CadReleaseFile | null =>
  release.files.find((one) => one.kind === kind && one.system === system) ?? null

/** Part by part, a missing part counting as 0, so the build 0.1.0.10 comes after 0.1.0.9 and both after the release 0.1.0. */
export function isLaterVersion(version: string, than: string): boolean {
  const [first, second] = [version, than].map((one) => one.split('.').map(Number))
  for (let index = 0; index < Math.max(first.length, second.length); index++) {
    const difference = (first[index] ?? 0) - (second[index] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return false
}
