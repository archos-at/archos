import 'server-only'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { z } from 'zod'
import { getCached } from '@/lib/cache'
import { NotFoundError } from '@/lib/api/errors'
import { FILE_SERVER_RELEASE_KEYS } from './release-keys'
import { DOTTED_VERSION, isLaterVersion } from './versions'
import { FILE_SERVER_PLATFORMS, type FileServerInstaller, type FileServerPlatform, type ProgramUpdate } from './wire'

export const FILE_SERVER_RELEASE_URL = 'FILE_SERVER_RELEASE_URL'
const RELEASE_KEY = 'file-server:release'
const RELEASE_MS = 5 * 60_000
const UNREACHABLE_MS = 60_000
const FETCH_MS = 10_000
const MOST_RELEASE_BYTES = 256 * 1024
const SIGNATURE_BYTES = 64

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
const envelopeSchema = z.object({
  keyId: z.string().min(1).max(100),
  payload: z.string().min(4).max(MOST_RELEASE_BYTES).regex(BASE64),
  signature: z.string().min(4).max(200).regex(BASE64),
})
type ReleaseEnvelope = z.infer<typeof envelopeSchema>

const fileFields = {
  system: z.enum(FILE_SERVER_PLATFORMS),
  file: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
}
const manifestSchema = z.object({
  schema: z.literal(1),
  version: z.string().regex(DOTTED_VERSION),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  publishedAt: z.iso.datetime({ offset: true }),
  artifacts: z
    .array(z.discriminatedUnion('kind', [z.object({ kind: z.literal('program'), arch: z.enum(['x64', 'arm64']), ...fileFields }), z.object({ kind: z.literal('script'), ...fileFields })]))
    .min(1)
    .max(20),
})
export type ReleaseManifest = z.infer<typeof manifestSchema>
type Artifact = ReleaseManifest['artifacts'][number]

export interface Release {
  address: URL
  envelope: ReleaseEnvelope
  manifest: ReleaseManifest
}

export type ReleaseKeys = Readonly<Record<string, string>>

/** The manifest an envelope carries, only when its key is pinned and its signature (ECDSA P-256, SHA-256, r‖s) holds. */
export function verifiedManifest(envelope: unknown, keys: ReleaseKeys = FILE_SERVER_RELEASE_KEYS): ReleaseManifest | null {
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

export function releaseAddress(env: NodeJS.ProcessEnv): URL | null {
  const given = env[FILE_SERVER_RELEASE_URL]?.trim() ?? ''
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

export interface ReleaseSource {
  env?: NodeJS.ProcessEnv
  keys?: ReleaseKeys
  fetcher?: typeof fetch
}

/** The release `FILE_SERVER_RELEASE_URL` names, fetched at most every few minutes and verified on every read; none when unset, unreachable or not genuine. */
export async function currentRelease({ env = process.env, keys = FILE_SERVER_RELEASE_KEYS, fetcher = fetch }: ReleaseSource = {}): Promise<Release | null> {
  const address = releaseAddress(env)
  if (address === null) return null
  const envelope = await getCached(RELEASE_KEY, RELEASE_MS, () => fetchEnvelope(address, fetcher), { negativeTtlMs: UNREACHABLE_MS })
  const manifest = envelope && verifiedManifest(envelope, keys)
  return envelope && manifest ? { address, envelope, manifest } : null
}

export function updateFor({ address, envelope, manifest }: Release, runs: string): ProgramUpdate | null {
  if (!isLaterVersion(manifest.version, runs)) return null
  const sha256 = createHash('sha256').update(Buffer.from(envelope.payload, 'base64')).digest('hex')
  return { version: manifest.version, url: address.href, sha256, signature: envelope.signature }
}

export async function offeredUpdate(runs: string, source?: ReleaseSource): Promise<ProgramUpdate | null> {
  const release = await currentRelease(source)
  return release && updateFor(release, runs)
}

const PREFERRED_ARCH: Readonly<Record<FileServerPlatform, 'x64' | 'arm64'>> = { windows: 'x64', macos: 'arm64', linux: 'x64' }

function programFor({ artifacts }: ReleaseManifest, system: FileServerPlatform): Artifact | undefined {
  const programs = artifacts.filter((one) => one.kind === 'program' && one.system === system)
  return programs.find((one) => one.kind === 'program' && one.arch === PREFERRED_ARCH[system]) ?? programs[0]
}

/** The script for Linux serves macOS too. */
const scriptFor = ({ artifacts }: ReleaseManifest, system: FileServerPlatform): Artifact | undefined =>
  artifacts.find((one) => one.kind === 'script' && one.system === (system === 'macos' ? 'linux' : system))

const besides = (address: URL, { file }: Artifact): string => new URL(file, address).href

export async function listInstallers(source?: ReleaseSource): Promise<FileServerInstaller[]> {
  const release = await currentRelease(source)
  if (!release) return []
  const { address, manifest } = release
  return FILE_SERVER_PLATFORMS.filter((system) => programFor(manifest, system)).map((system) => {
    const script = scriptFor(manifest, system)
    return {
      system,
      version: manifest.version,
      href: `/api/file-server/installer/${system}`,
      script: script ? { url: besides(address, script), sha256: script.sha256 } : null,
    }
  })
}

export async function installerAddress(system: string, source?: ReleaseSource): Promise<string> {
  const known = FILE_SERVER_PLATFORMS.find((one) => one === system)
  const release = known ? await currentRelease(source) : null
  const program = known && release ? programFor(release.manifest, known) : undefined
  if (!release || !program) throw new NotFoundError('There is no program for this system yet.')
  return besides(release.address, program)
}
