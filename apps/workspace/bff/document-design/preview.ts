import 'server-only'
import { ServiceUnavailableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import {
  findPlatformSkillRowByName,
  listPlatformSkillFiles,
} from '@/lib/skills/platform-repository'
import type { DesignPreviewFormat } from '@/shared/design-systems/preview'
import type { DesignSystemPreviewInput } from './design-system-wire'
import { served } from './folder'
import { makeDesignSample } from './preview-client'
import { readableDesignSystem } from './service'

async function formatSkill(
  format: DesignPreviewFormat
): Promise<{ path: string; base64: string }[]> {
  const row = await findPlatformSkillRowByName(format)
  if (!row || !row.published) {
    throw new ServiceUnavailableError(
      `The ${format} skill is not published, so no ${format} sample can be made.`
    )
  }
  const files = await listPlatformSkillFiles(row.id)
  return files.map(({ path, content }) => ({
    path,
    base64: Buffer.from(content).toString('base64'),
  }))
}

/** The system as a run mounts it (faces only where they may be embedded), set by the format skill's own script. */
export async function previewDesignSystem(
  session: AuthorizedSession,
  id: string,
  input: DesignSystemPreviewInput
): Promise<Response> {
  const system = await readableDesignSystem(session, id)
  const sample = await makeDesignSample({
    format: input.format,
    design: served(system),
    skill: await formatSkill(input.format),
  })
  const bytes = Buffer.from(sample.base64, 'base64')
  return new Response(bytes, {
    headers: {
      'Content-Type': sample.mediaType,
      'Content-Length': String(bytes.byteLength),
      'Content-Disposition': `attachment; filename="${sample.name.replace(/["\\\r\n]/g, '')}"`,
      'Cache-Control': 'no-store',
      ETag: `"${system.revision}-${input.format}"`,
    },
  })
}
