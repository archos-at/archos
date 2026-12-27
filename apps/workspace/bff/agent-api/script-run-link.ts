import 'server-only'

import { randomUUID } from 'node:crypto'
import { ApiError } from '@/lib/api/errors'
import { recordUploadLink } from '@/lib/documents/upload-link-stagings'
import { withTenant } from '@/lib/db/tenant-context'
import { files } from '@/lib/files/client'
import { uploadLinkHome } from '@/lib/files/home'
import { stageFile } from '@/lib/storage/admission'
import type { AgentPrincipal } from './principal'

export const RUN_FILE_LINK_SECONDS = 3600

export interface RunFileLink {
  url: string
  expiresAt: string
  stagedFileId: string
}

export type LinkedOrNot = { linked: RunFileLink } | { refused: string }

export async function linkRunFile(
  principal: Pick<AgentPrincipal, 'session'>,
  file: { name: string; bytes: Uint8Array; mimeType: string },
): Promise<LinkedOrNot> {
  const { organizationId, userId } = principal.session
  const stagedFileId = randomUUID()
  try {
    return await withTenant({ organizationId, userId }, async () => {
      await stageFile(organizationId, stagedFileId, uploadLinkHome(userId), {
        body: new Blob([file.bytes as BlobPart]).stream(),
        length: file.bytes.byteLength,
        contentType: file.mimeType,
      })
      const now = new Date()
      await recordUploadLink({
        fileId: stagedFileId,
        organizationId,
        userId,
        size: file.bytes.byteLength,
        expiresAt: new Date(now.getTime() + RUN_FILE_LINK_SECONDS * 1000),
        stagedAt: now,
      })
      const link = await files.link(organizationId, stagedFileId, { form: 'original', name: file.name, seconds: RUN_FILE_LINK_SECONDS })
      return { linked: { url: link.url, expiresAt: link.expires, stagedFileId } }
    })
  } catch (error) {
    if (error instanceof ApiError) return { refused: error.message }
    console.error('[mcp] script-run could not link a file', error)
    return { refused: 'the file store could not be reached' }
  }
}
