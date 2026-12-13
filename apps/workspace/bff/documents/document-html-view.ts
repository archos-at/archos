import 'server-only'
import { ApiError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { files } from '@/lib/files/client'
import { HTML_VIEW_MAX_BYTES, htmlViewResponse } from '@/lib/html-views/respond'
import { decodeTextBytes } from '@/lib/text/decode-text'
import { getAccessibleDocument } from './access'
import { deliveredFilename } from './agent-namespace'
import { answered, firstBytes } from './file-answers'
import { fileOf } from './file-of'
import { isHtmlViewSource } from './preview-types'

export async function viewDocumentHtml(session: AuthorizedSession, documentId: string): Promise<Response> {
  const doc = await getAccessibleDocument(session, documentId)
  if (!isHtmlViewSource(doc)) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only an HTML document opens as a view', {
      contentType: doc.contentType,
    })
  }

  const answer = await answered(files.bytes(doc.organizationId, fileOf(doc), { range: `bytes=0-${HTML_VIEW_MAX_BYTES}` }))
  const bytes = await firstBytes(answer, HTML_VIEW_MAX_BYTES + 1)
  await recordDocumentAccess(session, doc, 'preview')

  const truncated = bytes.byteLength > HTML_VIEW_MAX_BYTES
  return htmlViewResponse(decodeTextBytes(bytes.subarray(0, HTML_VIEW_MAX_BYTES), { truncated }).text, {
    trust: 'foreign',
    filename: deliveredFilename(doc.filename),
  })
}
