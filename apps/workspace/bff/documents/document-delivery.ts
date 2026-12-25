import 'server-only'
import { createHash } from 'node:crypto'
import { admitHandOver } from '@/lib/agent-api/acting-session'
import { contentDisposition } from './content-disposition'
import { deliveredFilename } from './agent-namespace'
import { isFolderVisibleToMember } from '@/lib/authz/folder-access'
import { ApiError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import { buildDocumentImageUrl, DOCUMENT_IMAGE_CACHE_CONTROL, verifyDocumentImageUrl } from '@/lib/images/signed-image-url'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Document } from '@/lib/db/schema/documents'
import { files, FilesRefusal } from '@/lib/files/client'
import { findDocumentInOrg } from './repository'
import { decodeTextBytes } from '@/lib/text/decode-text'
import { getAccessibleDocument } from './access'
import { hasPassedScreening, SCREENED_ONLY } from './document-reader'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { isIfcModelsEnabled } from '@/lib/authz/feature-flags'
import { MODEL_PICTURE_TYPE, pictureOfDocument, queueModelPicture } from '@/lib/bim/model-picture-store'
import { isIfcFilename } from '@/lib/bim/types'
import { isPage } from '@/lib/pages/page-document'
import type { PageOpening } from '@/lib/pages/opening-wire'
import { shownOpening } from '@/lib/pages/shown-opening'
import { answered, firstBytes, passedOn } from './file-answers'
import { fileOf } from './file-of'
import { INLINE_PREVIEW_CONTENT_TYPES, isPagePicture, mediaTypeOf, pagePictureType, TEXT_PREVIEW_CONTENT_TYPES as SHARED_TEXT_PREVIEW_CONTENT_TYPES } from './preview-types'

const PREVIEW_CONTENT_TYPES: readonly string[] = INLINE_PREVIEW_CONTENT_TYPES

const TEXT_PREVIEW_CONTENT_TYPES: readonly string[] = SHARED_TEXT_PREVIEW_CONTENT_TYPES

const TEXT_PREVIEW_MAX_BYTES = 256 * 1024

const OPTIMIZABLE_IMAGE_CONTENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
]

const PDF = 'application/pdf'

const downloadLinkSeconds = (): number => Number(process.env.DOCUMENT_LINK_TTL_SECONDS || 600)

const PREVIEW_LINK_SECONDS = 3600

const unsupported = (message: string, contentType: string | null) => () =>
  new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', message, { contentType })

export async function getDocumentDownload(
  session: AuthorizedSession,
  documentId: string,
  options: { format?: 'pdf' } = {}
): Promise<{
  downloadUrl: string
  filename: string
  contentType: string | null
  fileSize: number | null
}> {
  const doc = await getAccessibleDocument(session, documentId)
  const asPdf = options.format === 'pdf' && doc.contentType !== PDF
  const plain = deliveredFilename(doc.filename)
  const filename = asPdf ? pdfFilename(plain) : plain

  const link = await answered(
    files.link(doc.organizationId, fileOf(doc), { form: asPdf ? 'pdf' : 'original', name: filename, seconds: downloadLinkSeconds() }),
    unsupported('This file has no PDF form', doc.contentType)
  )
  await recordDocumentAccess(session, doc, 'download', { asPdf })

  return {
    downloadUrl: link.url,
    filename,
    contentType: asPdf ? PDF : doc.contentType,
    fileSize: asPdf ? null : doc.fileSize,
  }
}

function pdfFilename(filename: string): string {
  const dot = filename.lastIndexOf('.')
  return `${dot > 0 ? filename.slice(0, dot) : filename}.pdf`
}

export interface DocumentPreview {
  url: string
  contentType: string
  filename: string
  imageUrl: string | null
  rendition: boolean
  sourceContentType: string | null
}

export async function getDocumentPreview(
  session: AuthorizedSession,
  documentId: string
): Promise<DocumentPreview> {
  const doc = await getAccessibleDocument(session, documentId)
  const contentType = doc.contentType || 'application/octet-stream'
  const asItIs = PREVIEW_CONTENT_TYPES.includes(contentType)
  const name = deliveredFilename(doc.filename)

  const link = await answered(
    files.link(doc.organizationId, fileOf(doc), {
      form: asItIs ? 'original' : 'pdf',
      name: asItIs ? name : pdfFilename(name),
      inline: true,
      seconds: PREVIEW_LINK_SECONDS,
    }),
    unsupported('Preview not available for this file type', contentType)
  )
  await recordDocumentAccess(session, doc, 'preview')

  if (!asItIs) {
    return {
      url: link.url,
      contentType: PDF,
      filename: doc.filename,
      imageUrl: null,
      rendition: true,
      sourceContentType: doc.contentType ?? null,
    }
  }

  const imageUrl =
    OPTIMIZABLE_IMAGE_CONTENT_TYPES.includes(contentType) && hasPassedScreening(doc)
      ? buildDocumentImageUrl(session.organizationId, session.userId, documentId, 'original')
      : null

  return { url: link.url, contentType, filename: doc.filename, imageUrl, rendition: false, sourceContentType: null }
}

export async function streamDocumentFile(
  session: AuthorizedSession,
  documentId: string,
  asked: { range?: string | null; ifNoneMatch?: string | null } = {}
): Promise<Response> {
  const doc = await getAccessibleDocument(session, documentId)
  const served = isPagePicture(doc.contentType)
    ? () => recordDocumentAccess(session, doc, 'preview')
    : () => recordDocumentAccess(session, doc, 'pdf')
  return streamPagesOf(doc, served, asked)
}

export async function streamOriginalFile(session: AuthorizedSession, documentId: string): Promise<Response> {
  const doc = await getAccessibleDocument(session, documentId)
  const bytes = await answered(files.bytes(doc.organizationId, fileOf(doc), { form: 'original' }))
  await releasedAfter(bytes, deliveredFilename(doc.filename), () => recordDocumentAccess(session, doc, 'download', { asPdf: false }))
  return passedOn(bytes, {
    'Content-Type': doc.contentType || 'application/octet-stream',
    'Content-Disposition': contentDisposition('attachment', deliveredFilename(doc.filename)),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-cache',
  })
}

const servedTag = (doc: Pick<Document, 'contentHash' | 'updatedAt'>, file: string, form: 'original' | 'pdf'): string => {
  const stamp = [file, form, doc.contentHash ?? '', String(new Date(doc.updatedAt ?? 0).getTime())].join('\u0000')
  return `"${createHash('sha256').update(stamp).digest('base64url').slice(0, 27)}"`
}

/** The pages the document viewer draws (a PDF, a file's PDF form, or a picture as its own page) to a caller already holding the right: a member's session, or a guest's link (ADR-0214). */
export async function streamPagesOf(
  doc: Document,
  served: () => Promise<unknown>,
  { range = null, ifNoneMatch = null }: { range?: string | null; ifNoneMatch?: string | null } = {}
): Promise<Response> {
  const picture = pagePictureType(doc.contentType)
  const asItIs = doc.contentType === PDF || picture !== null
  const form = asItIs ? 'original' : 'pdf'
  const file = fileOf(doc)
  const etag = servedTag(doc, file, form)
  const cacheHeaders = { 'Cache-Control': 'private, no-cache', ETag: etag }
  if (ifNoneMatch?.split(',').some((tag) => tag.trim() === etag)) {
    return new Response(null, { status: 304, headers: cacheHeaders })
  }

  const name = deliveredFilename(doc.filename)
  const bytes = await answered(
    files.bytes(doc.organizationId, file, { form, range: range ?? undefined }),
    unsupported('Only PDF documents and pictures stream from this route', doc.contentType || 'application/octet-stream')
  )
  await releasedAfter(bytes, name, served)

  return passedOn(bytes, {
    'Content-Type': picture ?? PDF,
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': contentDisposition('inline', asItIs ? name : pdfFilename(name)),
    ...cacheHeaders,
    'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "frame-ancestors 'self'",
  })
}

async function releasedAfter(bytes: Response, name: string, served: () => Promise<unknown>): Promise<void> {
  try {
    admitHandOver(name, bytes)
    await served()
  } catch (error) {
    await bytes.body?.cancel().catch(() => undefined)
    throw error
  }
}

function readsInstead(doc: Document, contentType: string): string {
  if (isIfcFilename(doc.filename)) return `This is a building model: read it with document-read {"how":"model","id":"${doc.id}"}.`
  if (mediaTypeOf(contentType).startsWith('image/')) {
    return `This is a picture: read what was seen on it with document-read {"how":"visual","id":"${doc.id}"}, or look at it with document-look {"document":"${doc.id}"}.`
  }
  const where = doc.projectId ? `"projectId":"${doc.projectId}"` : `"shelf":"${doc.scope === 'personal' ? 'personal' : 'office_shelf'}"`
  return `Read its pages with passage-read {"document":"${doc.id}",${where}}, adding "page" or "clause".`
}

export async function getDocumentTextPreview(
  session: AuthorizedSession,
  documentId: string
): Promise<{ text: string; truncated: boolean; contentType: string; filename: string }> {
  const doc = await getAccessibleDocument(session, documentId)

  const contentType = doc.contentType || 'application/octet-stream'
  if (!TEXT_PREVIEW_CONTENT_TYPES.includes(mediaTypeOf(contentType))) {
    throw new ApiError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      `Not a text document: only plain text, Markdown and CSV files are served as text. ${readsInstead(doc, contentType)}`,
      { contentType }
    )
  }

  const answer = await answered(files.bytes(doc.organizationId, fileOf(doc), { range: `bytes=0-${TEXT_PREVIEW_MAX_BYTES}` }))
  const bytes = await firstBytes(answer, TEXT_PREVIEW_MAX_BYTES + 1)
  await recordDocumentAccess(session, doc, 'text')

  const truncated = bytes.byteLength > TEXT_PREVIEW_MAX_BYTES
  let { text } = decodeTextBytes(bytes.subarray(0, TEXT_PREVIEW_MAX_BYTES), { truncated })
  if (truncated) {
    const lastBreak = text.lastIndexOf('\n')
    if (lastBreak > 0) text = text.slice(0, lastBreak)
  }

  return { text, truncated, contentType, filename: doc.filename }
}

async function thumbnailOf(doc: Pick<Document, 'id' | 'organizationId'>, fileId: string): Promise<Response | null> {
  let thumbnail: Response
  try {
    thumbnail = await files.thumbnail(doc.organizationId, fileId)
  } catch (error) {
    const none = error instanceof FilesRefusal && (error.refused.error === 'no_such_form' || error.refused.error === 'no_such_file')
    if (!none) console.warn(`[documents] no thumbnail of document ${doc.id}:`, error)
    return null
  }
  if (thumbnail.headers.get('content-length') === '0') {
    await thumbnail.body?.cancel().catch(() => undefined)
    return null
  }
  return thumbnail
}

async function modelPictureOf(doc: Pick<Document, 'id' | 'organizationId'>): Promise<Response | null> {
  const picture = await pictureOfDocument(doc.organizationId, doc.id)
  if (picture.state !== 'drawn') return null
  return answered(files.bytes(doc.organizationId, picture.fileId))
}

export interface DocumentThumbnail {
  url: string | null
  /** The thumbnail is being drawn: ask again in a few seconds. */
  pending?: true
  /** How a page starts: it has no image, its picture is drawn from these. */
  opening?: PageOpening
}

export async function getDocumentThumbnail(session: AuthorizedSession, documentId: string): Promise<DocumentThumbnail> {
  const doc = await getAccessibleDocument(session, documentId)
  if (!hasPassedScreening(doc) || doc.fileId === null) return { url: null }
  if (isPage(doc)) return { url: null, opening: await shownOpening(doc) }

  if (isIfcFilename(doc.filename)) {
    if (!isIfcModelsEnabled(session)) return { url: null }
    const picture = await pictureOfDocument(session.organizationId, doc.id)
    if (picture.state === 'none') return { url: null }
    if (picture.state === 'to_draw') {
      await queueModelPicture(session.organizationId, doc.id, picture)
      return { url: null, pending: true }
    }
  }

  return { url: buildDocumentImageUrl(session.organizationId, session.userId, documentId, 'thumb') }
}

export async function streamDocumentImage(
  documentId: string,
  params: URLSearchParams
): Promise<Response> {
  const verified = verifyDocumentImageUrl(documentId, params)
  if (!verified.ok) {
    if (verified.reason === 'disabled') {
      throw new ApiError(503, 'IMAGE_URLS_DISABLED', 'Signed image URLs are not configured')
    }
    throw new ForbiddenError('Invalid or expired image URL')
  }

  const { organizationId, userId, variant } = verified.claims
  const doc = await findDocumentInOrg(documentId, organizationId, SCREENED_ONLY)
  if (!doc) throw new NotFoundError()
  if (
    doc.scope === 'project' &&
    doc.projectId &&
    !(await isFolderVisibleToMember(organizationId, doc.projectId, doc.folderId, userId))
  ) {
    throw new NotFoundError()
  }

  const isModel = variant === 'thumb' && isIfcFilename(doc.filename)
  const drawnType = isModel ? MODEL_PICTURE_TYPE : 'image/jpeg'
  const contentType = variant === 'thumb' ? drawnType : doc.contentType || ''
  if (!contentType.startsWith('image/')) throw new NotFoundError()

  const fileId = fileOf(doc)
  const thumbnail = () => (isModel ? modelPictureOf(doc) : thumbnailOf(doc, fileId))
  const image = variant === 'thumb' ? await thumbnail() : await originalImageOf(doc.organizationId, fileId)
  if (!image) throw new NotFoundError('Image not available')

  return passedOn(image, {
    'Content-Type': contentType,
    'Content-Disposition': 'inline',
    'Cache-Control': DOCUMENT_IMAGE_CACHE_CONTROL,
    'X-Content-Type-Options': 'nosniff',
  })
}

async function originalImageOf(organizationId: string, fileId: string): Promise<Response | null> {
  const image = await answered(files.bytes(organizationId, fileId))
  if (image.headers.get('content-length') !== '0') return image
  await image.body?.cancel().catch(() => undefined)
  return null
}
