import 'server-only'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { ApiError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { HTML_VIEW_MAX_BYTES, htmlViewResponse } from '@/lib/html-views/respond'
import { s3Client } from '@/lib/s3'
import { resolveDocumentBucket } from '@/lib/storage/bucket'
import { decodeTextBytes } from '@/lib/text/decode-text'
import { getAccessibleDocument } from './access'
import { deliveredFilename } from './agent-namespace'
import { isHtmlViewSource } from './preview-types'

const CONTENT_RANGE_TOTAL = /^bytes \d+-\d+\/(\d+)$/

function totalFromContentRange(contentRange: string | undefined): number | null {
  const match = contentRange ? CONTENT_RANGE_TOTAL.exec(contentRange.trim()) : null
  return match ? Number(match[1]) : null
}

export async function viewDocumentHtml(session: AuthorizedSession, documentId: string): Promise<Response> {
  const doc = await getAccessibleDocument(session, documentId)
  if (!doc.storageKey) throw new NotFoundError('File not available')
  if (!isHtmlViewSource(doc)) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Only an HTML document opens as a view', {
      contentType: doc.contentType,
    })
  }

  let bytes: Uint8Array
  let total: number | null = null
  try {
    const object = await s3Client.send(
      new GetObjectCommand({
        Bucket: resolveDocumentBucket(doc.storageBucket),
        Key: doc.storageKey,
        Range: `bytes=0-${HTML_VIEW_MAX_BYTES - 1}`,
      })
    )
    if (!object.Body) throw new NotFoundError('File not available')
    bytes = await object.Body.transformToByteArray()
    total = totalFromContentRange(object.ContentRange)
  } catch {
    throw new NotFoundError('File not available')
  }
  await recordDocumentAccess(session, doc, 'preview')

  const truncated = (doc.fileSize ?? total ?? bytes.byteLength) > bytes.byteLength
  return htmlViewResponse(decodeTextBytes(bytes, { truncated }).text, {
    trust: 'foreign',
    filename: deliveredFilename(doc.filename),
  })
}
