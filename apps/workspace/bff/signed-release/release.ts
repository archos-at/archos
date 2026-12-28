import 'server-only'
import { createPublicKey, verify } from 'node:crypto'
import { z } from 'zod'
import { DOTTED_VERSION } from './versions'

export const RELEASE_MS = 5 * 60_000
export const UNREACHABLE = { negativeTtlMs: 60_000 }
const FETCH_MS = 10_000
const MOST_RELEASE_BYTES = 256 * 1024
const SIGNATURE_BYTES = 64

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
const envelopeSchema = z.object({
  keyId: z.string().min(1).max(100),
  payload: z.string().min(4).max(MOST_RELEASE_BYTES).regex(BASE64),
  signature: z.string().min(4).max(200).regex(BASE64),
})
export type ReleaseEnvelope = z.infer<typeof envelopeSchema>

export const manifestFields = {
  schema: z.literal(1),
  version: z.string().regex(DOTTED_VERSION),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  publishedAt: z.iso.datetime({ offset: true }),
}
export const artifactFields = {
  file: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
}

/** Public keys in PEM, by the `keyId` an envelope names. */
export type ReleaseKeys = Readonly<Record<string, string>>

export interface SignedRelease<Manifest> {
  address: URL
  envelope: ReleaseEnvelope
  manifest: Manifest
}

type Load = () => Promise<ReleaseEnvelope | null>

export interface ReleaseSource {
  env?: NodeJS.ProcessEnv
  keys?: ReleaseKeys
  fetcher?: typeof fetch
}

function releaseAddress(given: string): URL | null {
  if (!URL.canParse(given)) return null
  const address = new URL(given)
  return address.protocol === 'https:' && !address.username && !address.password ? address : null
}

async function fetchEnvelope(address: URL, fetcher: typeof fetch): Promise<ReleaseEnvelope | null> {
  try {
    const response = await fetcher(address, { signal: AbortSignal.timeout(FETCH_MS), headers: { accept: 'application/json' }, cache: 'no-store' })
    const body = response.ok ? await response.arrayBuffer() : null
    if (body === null || body.byteLength > MOST_RELEASE_BYTES) return null
    return envelopeSchema.safeParse(JSON.parse(new TextDecoder().decode(body))).data ?? null
  } catch {
    return null
  }
}

interface ReleasesOf<Manifest> {
  variable: string
  manifestSchema: z.ZodType<Manifest>
  pinned: ReleaseKeys
  kept: (load: Load) => ReturnType<Load>
}

export function signedReleases<Manifest>({ variable, manifestSchema, pinned, kept }: ReleasesOf<Manifest>) {
  /** The manifest an envelope carries, only when its key is pinned and its signature (ECDSA P-256, SHA-256, r‖s) holds. */
  function verifiedManifest(envelope: unknown, keys: ReleaseKeys = pinned): Manifest | null {
    const { data } = envelopeSchema.safeParse(envelope)
    if (!data || !Object.hasOwn(keys, data.keyId)) return null
    const signature = Buffer.from(data.signature, 'base64')
    const payload = Buffer.from(data.payload, 'base64')
    if (signature.length !== SIGNATURE_BYTES) return null
    try {
      const key = { key: createPublicKey(keys[data.keyId]), dsaEncoding: 'ieee-p1363' as const }
      if (!verify('sha256', payload, key, signature)) return null
      return manifestSchema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(payload))).data ?? null
    } catch {
      return null
    }
  }

  /** Fetched at most every few minutes and verified on every read; none when unset, unreachable or not genuine. */
  async function currentRelease({ env = process.env, keys = pinned, fetcher = fetch }: ReleaseSource = {}): Promise<SignedRelease<Manifest> | null> {
    const address = releaseAddress(env[variable]?.trim() ?? '')
    if (address === null) return null
    const envelope = await kept(() => fetchEnvelope(address, fetcher))
    const manifest = envelope && verifiedManifest(envelope, keys)
    return envelope && manifest ? { address, envelope, manifest } : null
  }

  return { verifiedManifest, currentRelease }
}
