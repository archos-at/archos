import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { NotFoundError } from '@/lib/api/errors'
import { artifactFields, manifestFields, signedReleases, type ReleaseSource, type SignedRelease } from '@/lib/signed-release/release'
import { isLaterVersion } from '@/lib/signed-release/versions'
import { FILE_SERVER_RELEASE_KEYS } from './release-keys'
import { FILE_SERVER_PLATFORMS, type FileServerInstaller, type FileServerPlatform, type ProgramUpdate } from './wire'

const fileFields = { system: z.enum(FILE_SERVER_PLATFORMS), ...artifactFields }
const manifestSchema = z.object({
  ...manifestFields,
  artifacts: z
    .array(z.discriminatedUnion('kind', [z.object({ kind: z.literal('program'), arch: z.enum(['x64', 'arm64']), ...fileFields }), z.object({ kind: z.literal('script'), ...fileFields })]))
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
