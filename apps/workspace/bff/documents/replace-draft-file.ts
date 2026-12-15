import 'server-only'
import { UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { assertWithinStorageQuota } from '@/lib/storage/service'
import { normalizeContentType } from './agent-file-types'
import { contentDigest } from './content-digest'
import { replaceVersionFile } from './lifecycle'
import { admitFileBeforeReading } from './upload-admission'

/**
 * A person puts a file of their own into a draft (`replace_file`). The draft
 * keeps its kind of file: a plan stays a PDF. The bytes are judged as any
 * draft's are until the draft becomes current, when ingestion screens them.
 */
export async function replaceDraftFile(
  session: AuthorizedSession,
  documentId: string,
  versionId: string,
  upload: File,
  ifMatch: string,
  request?: Request,
): Promise<DocumentVersion> {
  await admitFileBeforeReading(session, { filename: upload.name, size: upload.size })
  await assertWithinStorageQuota(session.organizationId, upload.size)
  const bytes = Buffer.from(await upload.arrayBuffer())
  return replaceVersionFile(session, documentId, versionId, ifMatch, { request, op: 'replace_file' }, (document, version) => {
    const kind = normalizeContentType(version.contentType ?? document.contentType ?? '')
    const sent = normalizeContentType(upload.type || kind)
    if (kind && sent !== kind) {
      throw new UnprocessableError(`This draft is ${kind}; upload a file of the same kind`, {
        reason: 'not-the-draft-type',
        contentType: sent,
      })
    }
    return Promise.resolve({ bytes, contentType: kind || sent, contentHash: contentDigest(bytes) })
  })
}
