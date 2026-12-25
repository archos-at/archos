import 'server-only'
import { ServiceUnavailableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { contentDisposition } from '@/lib/documents/content-disposition'
import {
  findPlatformSkillRowByName,
  listPlatformSkillFiles,
} from '@/lib/skills/platform-repository'
import type { DesignPreviewFormat } from '@/shared/design-systems/preview'
import { linkRunFile } from '@/lib/agent-api/script-run-link'
import type { DesignSystemDraftPreviewInput, DesignSystemPreviewInput } from './design-system-wire'
import { served, type LocalisedDesignSystem } from './folder'
import { draftDesignSystem } from './manage'
import { makeDesignSample, type DesignSample } from './preview-client'
import { readableDesignSystem } from './service'

type WireFile = { path: string; base64: string }

const IMPORTED_SKILL = /\/workspace\/skills\/([A-Za-z0-9][A-Za-z0-9_-]*)\//g
const SCRIPT = /\.(?:js|mjs|ts|py)$/

async function publishedFiles(name: string): Promise<WireFile[] | null> {
  const row = await findPlatformSkillRowByName(name)
  if (!row || !row.published) return null
  const files = await listPlatformSkillFiles(row.id)
  return files.map(({ path, content }) => ({ path, base64: Buffer.from(content).toString('base64') }))
}

function importedNames(files: WireFile[]): string[] {
  const scripts = files.filter(({ path }) => SCRIPT.test(path))
  const text = scripts.map(({ base64 }) => Buffer.from(base64, 'base64').toString('utf8')).join('\n')
  return [...new Set([...text.matchAll(IMPORTED_SKILL)].map(([, name]) => name))]
}

/** The format skill and, as a run mounts them, the platform skills its scripts import by path. */
async function formatSkill(
  format: DesignPreviewFormat
): Promise<{ skill: WireFile[]; imports: { name: string; files: WireFile[] }[] }> {
  const skill = await publishedFiles(format)
  if (!skill) {
    throw new ServiceUnavailableError(
      `The ${format} skill is not published, so no ${format} sample can be made.`
    )
  }
  const imports: { name: string; files: WireFile[] }[] = []
  const seen = new Set<string>([format])
  const wanted = importedNames(skill)
  for (let name = wanted.shift(); name !== undefined; name = wanted.shift()) {
    if (seen.has(name)) continue
    seen.add(name)
    const files = await publishedFiles(name)
    if (!files) continue
    imports.push({ name, files })
    wanted.push(...importedNames(files))
  }
  return { skill, imports }
}

async function sampleIn(system: LocalisedDesignSystem, format: DesignPreviewFormat): Promise<DesignSample> {
  return makeDesignSample({ format, design: served(system), ...(await formatSkill(format)) })
}

export interface DraftSample {
  readonly format: DesignPreviewFormat
  readonly name: string
  readonly mediaType: string
  readonly bytes: number
  readonly stagedFileId: string
  readonly url: string
  readonly expiresAt: string
}

/** A sample in a look nobody has saved, kept an hour so its pages can be looked at before the look is proposed. */
export async function previewDraftDesignSystem(
  session: AuthorizedSession,
  { format, ...draft }: DesignSystemDraftPreviewInput
): Promise<{ sample: DraftSample }> {
  const { name, mediaType, base64 } = await sampleIn(await draftDesignSystem(session, draft), format)
  const bytes = Buffer.from(base64, 'base64')
  const kept = await linkRunFile({ session }, { name, bytes, mimeType: mediaType })
  if ('refused' in kept) throw new ServiceUnavailableError(`The sample was made but cannot be shown: ${kept.refused}`)
  return { sample: { format, name, mediaType, bytes: bytes.byteLength, ...kept.linked } }
}

/** The system as a run mounts it (faces only where they may be embedded), set by the format skill's own script. */
export async function previewDesignSystem(
  session: AuthorizedSession,
  id: string,
  input: DesignSystemPreviewInput
): Promise<Response> {
  const system = await readableDesignSystem(session, id)
  const sample = await sampleIn(system, input.format)
  const bytes = Buffer.from(sample.base64, 'base64')
  return new Response(bytes, {
    headers: {
      'Content-Type': sample.mediaType,
      'Content-Length': String(bytes.byteLength),
      'Content-Disposition': contentDisposition('attachment', sample.name),
      'Cache-Control': 'no-store',
      ETag: `"${system.revision}-${input.format}"`,
    },
  })
}
