import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { NotFoundError, ServiceUnavailableError } from '@/lib/api/errors'
import { artifactFields, manifestFields, signedReleases, type ReleaseSource, type SignedRelease } from '@/lib/signed-release/release'
import { isLaterVersion } from '@/lib/signed-release/versions'
import { FILE_SERVER_RELEASE_KEYS } from './release-keys'
import { FILE_SERVER_PLATFORMS, type FileServerOffer, type FileServerPlatform, type ProgramUpdate } from './wire'

const fileFields = { system: z.enum(FILE_SERVER_PLATFORMS), ...artifactFields }
const builtFields = { arch: z.enum(['x64', 'arm64']), ...fileFields }
const manifestSchema = z.object({
  ...manifestFields,
  image: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.:-]*(?:\/[a-z0-9][a-z0-9._-]*)+:[A-Za-z0-9._-]+$/)
    .optional(),
  artifacts: z
    .array(z.discriminatedUnion('kind', [z.object({ kind: z.literal('program'), ...builtFields }), z.object({ kind: z.literal('app'), ...builtFields }), z.object({ kind: z.literal('script'), ...fileFields })]))
    .min(1)
    .max(20),
})
type ReleaseManifest = z.infer<typeof manifestSchema>
type Artifact = ReleaseManifest['artifacts'][number]

export const { verifiedManifest, currentRelease } = signedReleases('FILE_SERVER_RELEASE_URL', manifestSchema, FILE_SERVER_RELEASE_KEYS)

function updateFor({ address, envelope, manifest }: SignedRelease<ReleaseManifest>, runs: string): ProgramUpdate | null {
  if (!isLaterVersion(manifest.version, runs)) return null
  const sha256 = createHash('sha256').update(Buffer.from(envelope.payload, 'base64')).digest('hex')
  return { version: manifest.version, url: address.href, sha256, signature: envelope.signature }
}

export async function offeredUpdate(runs: string, source?: ReleaseSource): Promise<ProgramUpdate | null> {
  const release = await currentRelease(source)
  return release && updateFor(release, runs)
}

/** What opens on a double-click: on Windows the program itself, on a Mac an app around it. */
const OPENS: Partial<Record<FileServerPlatform, { kind: 'program' | 'app'; arch: 'x64' | 'arm64' }>> = {
  windows: { kind: 'program', arch: 'x64' },
  macos: { kind: 'app', arch: 'arm64' },
}

function openedOn({ artifacts }: ReleaseManifest, system: FileServerPlatform): Artifact | undefined {
  const wanted = OPENS[system]
  const here = artifacts.flatMap((one) => (one.kind !== 'script' && one.system === system && one.kind === wanted?.kind ? [one] : []))
  return here.find(({ arch }) => arch === wanted?.arch) ?? here[0]
}

/** The script for Linux serves macOS too. */
const scriptFor = ({ artifacts }: ReleaseManifest, system: FileServerPlatform): Artifact | undefined =>
  artifacts.find((one) => one.kind === 'script' && one.system === (system === 'macos' ? 'linux' : system))

const besides = (address: URL, { file }: Artifact): string => new URL(file, address).href

export async function currentOffer(source?: ReleaseSource): Promise<FileServerOffer> {
  const release = await currentRelease(source)
  if (!release) return { installers: [], containerImage: null }
  const { address, manifest } = release
  const installers = FILE_SERVER_PLATFORMS.map((system) => {
    const script = scriptFor(manifest, system)
    return {
      system,
      version: manifest.version,
      href: openedOn(manifest, system) ? `/api/file-server/installer/${system}` : null,
      script: script ? { url: besides(address, script), sha256: script.sha256 } : null,
    }
  }).filter(({ href, script }) => href ?? script)
  return { installers, containerImage: manifest.image ?? null }
}

/** Passes on what arrives and hashes it. The last piece waits for the proof, so another file never ends up complete. */
function proven({ sha256, bytes }: Artifact): TransformStream<Uint8Array, Uint8Array> {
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
      if (seen !== bytes || hash.digest('hex') !== sha256) return controller.error(new Error('The downloaded program is not the one that was released.'))
      if (held) controller.enqueue(held)
    },
  })
}

export interface OpenedInstaller {
  body: ReadableStream<Uint8Array>
  bytes: number
  extension: string
}

export async function openInstaller(system: string, signal: AbortSignal, source: ReleaseSource = {}): Promise<OpenedInstaller> {
  const known = FILE_SERVER_PLATFORMS.find((one) => one === system)
  const release = known ? await currentRelease(source) : null
  const file = known && release ? openedOn(release.manifest, known) : undefined
  if (!release || !file) throw new NotFoundError('There is no program for this system yet.')
  const { fetcher = fetch } = source
  const answer = await fetcher(besides(release.address, file), { signal, cache: 'no-store' }).catch(() => null)
  if (!answer?.ok || !answer.body) throw new ServiceUnavailableError('The program could not be fetched just now. Try again shortly.')
  return { body: answer.body.pipeThrough(proven(file)), bytes: file.bytes, extension: file.file.slice(file.file.lastIndexOf('.')) }
}
