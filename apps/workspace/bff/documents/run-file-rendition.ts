import 'server-only'
import { createHash } from 'node:crypto'
import { NotFoundError, PayloadTooLargeError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { officePdf } from '@/lib/conversations/draft-rendition'
import { AGENT_FILE_MAX_BYTES } from '@/lib/documents/agent-file-types'
import { readBlob } from '@/lib/files/blobs'
import { files } from '@/lib/files/client'
import { uploadLinkHome } from '@/lib/files/home'
import { isLiveUploadLink } from './upload-link-stagings'

const OFFICE: Readonly<Record<string, string>> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'file.docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'file.xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'file.pptx',
}

const SHOWN_AS_IS: ReadonlySet<string> = new Set(['application/pdf', 'image/png', 'image/jpeg'])

export const RUN_FILE_GONE =
  'No file a script-run returned is waiting under this stagedFileId: it lives as long as its link (an hour). Run the script again for a new one.'

export async function renderRunFile(session: AuthorizedSession, stagedFileId: string): Promise<Response> {
  const { organizationId, userId } = session
  const staged = await files.file(organizationId, stagedFileId)
  if (!staged || staged.home !== uploadLinkHome(userId) || !(await isLiveUploadLink(organizationId, userId, stagedFileId))) {
    throw new NotFoundError(RUN_FILE_GONE)
  }
  const office = OFFICE[staged.media]
  if (!office && !SHOWN_AS_IS.has(staged.media)) {
    throw new UnprocessableError('Only a PDF, Word, Excel, PowerPoint, PNG or JPEG file a script-run returned can be shown', {
      reason: 'no-rendition',
    })
  }
  if (staged.size > AGENT_FILE_MAX_BYTES) throw new PayloadTooLargeError(AGENT_FILE_MAX_BYTES)
  const bytes = await readBlob(organizationId, stagedFileId)
  if (!bytes) throw new NotFoundError(RUN_FILE_GONE)
  const etag = `"${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}"`
  const shown = office ? await officePdf(organizationId, `run\u0000${stagedFileId}`, { filename: office, bytes, contentType: staged.media, etag }) : bytes
  return new Response(Buffer.from(shown), {
    status: 200,
    headers: {
      'Cache-Control': 'private, no-cache',
      ETag: etag,
      'Content-Type': office ? 'application/pdf' : staged.media,
      'Content-Length': String(shown.byteLength),
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
