import 'server-only'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { z } from 'zod'
import { originOf, type ReleaseOrigin, type ReleaseProduct } from './origin'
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

export interface ReleaseArtifact {
  file: string
  sha256: string
  bytes: number
}

/** Passes on what arrives and hashes it. The last piece waits for the proof, so another file never ends up complete. */
export function proven({ sha256, bytes }: ReleaseArtifact): TransformStream<Uint8Array, Uint8Array> {
  const hash = createHash('sha256')
  let seen = 0
  let held: Uint8Array | null = null
  return new TransformStream({
    transform(piece, controller) {
      hash.update(piece)
      seen += piece.byteLength
      if (held) controller.enqueue(held)
      held = piece
    },
    flush(controller) {
      if (seen !== bytes || hash.digest('hex') !== sha256) return controller.error(new Error('The downloaded file is not the one that was released.'))
      if (held) controller.enqueue(held)
    },
  })
}

export type ReleaseKeys = Readonly<Record<string, string>>

export interface SignedRelease<Manifest> extends Pick<ReleaseOrigin, 'address' | 'served' | 'file'> {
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

async function fetchEnvelope(origin: ReleaseOrigin): Promise<ReleaseEnvelope | null> {
  try {
    const response = await origin.envelope({ signal: AbortSignal.timeout(FETCH_MS), headers: { accept: 'application/json' }, cache: 'no-store' })
    const body = response.ok ? await response.arrayBuffer() : null
    if (body === null || body.byteLength > MOST_RELEASE_BYTES) return null
    return envelopeSchema.safeParse(JSON.parse(new TextDecoder().decode(body))).data ?? null
  } catch {
    return null
  }
}

interface ReleasesOf<Manifest> {
  product: ReleaseProduct
  variable: string
  manifestSchema: z.ZodType<Manifest>
  pinned: ReleaseKeys
  kept: (load: Load) => ReturnType<Load>
}

export function signedReleases<Manifest>({ product, variable, manifestSchema, pinned, kept }: ReleasesOf<Manifest>) {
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
    const named = releaseAddress(env[variable]?.trim() ?? '')
    const origin = named && originOf(product, named, env, fetcher)
    if (!origin) return null
    const envelope = await kept(() => fetchEnvelope(origin))
    const manifest = envelope && verifiedManifest(envelope, keys)
    const { address, served, file } = origin
    return envelope && manifest ? { address, served, file, envelope, manifest } : null
  }

  return { verifiedManifest, currentRelease }
}
