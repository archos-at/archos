import 'server-only'
import { z } from 'zod'
import { artifactFields, manifestFields, signedReleases, type ReleaseEnvelope, type ReleaseSource } from '@/lib/signed-release/release'
import { CAD_RELEASE_KEYS } from './release-keys'
import { CAD_SYSTEMS } from './setup-wire'

const manifestSchema = z.object({
  ...manifestFields,
  addonPipe: z.number().int().positive(),
  artifacts: z
    .array(z.object({ kind: z.enum(['installer', 'connector']), system: z.enum(CAD_SYSTEMS), ...artifactFields }))
    .min(1)
    .max(20),
})
export type CadReleaseManifest = z.infer<typeof manifestSchema>
type CadReleaseArtifact = CadReleaseManifest['artifacts'][number]
export type CadReleaseKind = CadReleaseArtifact['kind']
export type CadReleaseFile = CadReleaseArtifact & { address: string }

export interface CadRelease {
  envelope: ReleaseEnvelope
  manifest: CadReleaseManifest
  files: CadReleaseFile[]
}

const releases = signedReleases('CAD_RELEASE_URL', manifestSchema, CAD_RELEASE_KEYS)
export const { verifiedManifest } = releases

export async function currentRelease(source?: ReleaseSource): Promise<CadRelease | null> {
  const release = await releases.currentRelease(source)
  if (!release) return null
  const { address, envelope, manifest } = release
  return { envelope, manifest, files: manifest.artifacts.map((artifact) => ({ ...artifact, address: new URL(artifact.file, address).href })) }
}

export const fileOf = (release: CadRelease, kind: CadReleaseKind, system: string | null): CadReleaseFile | null =>
  release.files.find((one) => one.kind === kind && one.system === system) ?? null
