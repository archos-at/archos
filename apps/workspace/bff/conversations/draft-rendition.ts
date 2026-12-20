import 'server-only'
import { ServiceUnavailableError, UnprocessableError, UpstreamError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { contentDisposition } from '@/lib/documents/content-disposition'
import { files, FilesRefusal, FilesUnreachable } from '@/lib/files/client'
import { readConversationDraftBytes } from './draft-file'

const DRAFT_RENDITION_TIMEOUT_MS = 45_000

const MAX_CACHED_RENDITION_BYTES = 8_000_000

const MAX_CACHED_RENDITIONS = 32

const renditions = new Map<string, Uint8Array>()

function remember(key: string, pdf: Uint8Array): void {
  if (pdf.byteLength > MAX_CACHED_RENDITION_BYTES) return
  renditions.delete(key)
  renditions.set(key, pdf)
  while (renditions.size > MAX_CACHED_RENDITIONS) {
    const oldest = renditions.keys().next().value
    if (oldest === undefined) break
    renditions.delete(oldest)
  }
}

function recall(key: string): Uint8Array | null {
  const hit = renditions.get(key)
  if (!hit) return null
  renditions.delete(key)
  renditions.set(key, hit)
  return hit
}

export function forgetDraftRenditions(): void {
  renditions.clear()
}

const NOT_OFFERED: readonly FilesRefusal['refused']['error'][] = ['unavailable']

export interface OfficeFile {
  readonly filename: string
  readonly bytes: Uint8Array
  readonly contentType: string
  readonly etag: string
}

export async function officePdf(organizationId: string, scope: string, file: OfficeFile): Promise<Uint8Array> {
  const key = `${organizationId}\u0000${scope}\u0000${file.etag}`
  const cached = recall(key)
  if (cached) return cached
  try {
    const answer = await files.pdf(
      organizationId,
      file.filename,
      { body: Buffer.from(file.bytes), contentType: file.contentType },
      AbortSignal.timeout(DRAFT_RENDITION_TIMEOUT_MS),
    )
    const pdf = new Uint8Array(await answer.arrayBuffer())
    remember(key, pdf)
    return pdf
  } catch (error) {
    if (error instanceof FilesUnreachable || (error instanceof FilesRefusal && NOT_OFFERED.includes(error.refused.error))) {
      throw new ServiceUnavailableError('Office preview is not available right now')
    }
    throw new UpstreamError('The file could not be shown as a PDF', { reason: 'rendition-failed' })
  }
}

function pdfName(filename: string): string {
  const dot = filename.lastIndexOf('.')
  return `${dot > 0 ? filename.slice(0, dot) : filename}.pdf`
}

export async function renderConversationDraft(
  session: AuthorizedSession,
  conversationId: string,
  path: string,
  ifNoneMatch: string | null,
): Promise<Response> {
  const draft = await readConversationDraftBytes(session, conversationId, path)
  if (draft.type.preview !== 'office' && draft.type.preview !== 'pdf') {
    throw new UnprocessableError('Only Word, Excel, PowerPoint and PDF drafts have a PDF rendition', {
      reason: 'no-rendition',
    })
  }
  const headers = {
    'Cache-Control': 'private, no-cache',
    ETag: draft.etag,
    'X-Content-Type-Options': 'nosniff',
  }
  if (ifNoneMatch === draft.etag) return new Response(null, { status: 304, headers })

  const pdf =
    draft.type.preview === 'pdf'
      ? draft.bytes
      : await officePdf(session.organizationId, conversationId, { ...draft, contentType: draft.type.contentType })
  return new Response(Buffer.from(pdf), {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': 'application/pdf',
      'Content-Length': String(pdf.byteLength),
      'Content-Disposition': contentDisposition('inline', pdfName(draft.filename)),
      'Content-Security-Policy': "frame-ancestors 'self'",
    },
  })
}
