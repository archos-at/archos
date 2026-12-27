import 'server-only'
import { EncryptedPDFError } from 'pdf-lib'
import { getTranslations } from '@/i18n/server'
import { documentChangesCopy } from '@/i18n/namespaces/document-changes'
import { filesCopy } from '@/i18n/namespaces/files'
import { admitHandOver } from '@/lib/agent-api/acting-session'
import { AGENT_KIND } from '@/lib/agent-kind'
import { aiProvenanceMarking } from '@/lib/ai-provenance'
import { NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { PRODUCT_NAME } from '@/lib/brand'
import type { Document } from '@/lib/db/schema/documents'
import type { PlanDrawingRow } from '@/lib/db/schema/plan-drawings'
import { getAccessibleDocument } from '@/lib/documents/access'
import { documentDisplayName, splitDocumentName } from '@/lib/documents/display-name'
import { answered, firstBytes } from '@/lib/documents/file-answers'
import { fileOf } from '@/lib/documents/file-of'
import { pagePictureType } from '@/lib/documents/preview-types'
import { mayReceiveVersionBytes } from '@/lib/documents/version-content'
import { findDocumentVersion } from '@/lib/documents/version-repository'
import type { DocumentReader } from '@/lib/documents/visibility'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { files } from '@/lib/files/client'
import { withAiProvenanceXmp } from '@/lib/pdf/xmp-metadata'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { TooMuchInk } from './ink'
import { pageOfPicture, withDrawings, type PrintedDrawing } from './pdf'
import { listDrawings, type DrawnOn } from './repository'
import { drawnVersions, placeOf } from './service'
import type { DrawingsPdfQuery, DrawnVersion, PdfRefusal } from './wire'

const PDF = 'application/pdf'
const LARGEST_PDF_BYTES = 150 * 1024 * 1024
const PICTURE_LONG_SIDE = 4000
const READ_AT_ONCE = 200

const REFUSED: Readonly<Record<PdfRefusal, string>> = {
  'no-drawings': 'Nobody drew on this version.',
  protected: 'The PDF is protected against changes, so nothing can be written over it.',
  unreadable: 'This file cannot be written over.',
  'too-large': 'The file or its drawings are too large to write as one PDF.',
}

const refused = (reason: PdfRefusal) => new UnprocessableError(REFUSED[reason], { reason })

async function allDrawings(at: DrawnOn, reader: DocumentReader): Promise<PlanDrawingRow[]> {
  const rows: PlanDrawingRow[] = []
  for (;;) {
    const next = await listDrawings(at, reader, { limit: READ_AT_ONCE, offset: rows.length })
    rows.push(...next.slice(0, READ_AT_ONCE))
    if (next.length <= READ_AT_ONCE) return rows
  }
}

async function pagesOf(session: AuthorizedSession, doc: Document, versionId: string): Promise<Uint8Array> {
  const version = await findDocumentVersion(versionId, doc.id, session.organizationId)
  const isCurrent = versionId === doc.publishedVersionId
  if (!isCurrent && (!version || !(await mayReceiveVersionBytes(session, doc, version)))) throw new NotFoundError('Version not found')
  const file = fileOf(isCurrent || !version ? doc : version)
  const contentType = (isCurrent ? doc.contentType : version?.contentType) ?? doc.contentType
  if (pagePictureType(contentType) !== null) {
    const picture = await answered(files.picture(doc.organizationId, file, 1, PICTURE_LONG_SIDE), () => refused('unreadable'))
    return pageOfPicture(new Uint8Array(await picture.arrayBuffer()))
  }
  const answer = await answered(files.bytes(doc.organizationId, file, { form: contentType === PDF ? 'original' : 'pdf' }), () => refused('unreadable'))
  const size = Number(answer.headers.get('content-length') ?? 0)
  if (size > LARGEST_PDF_BYTES) {
    await answer.body?.cancel().catch(() => undefined)
    throw refused('too-large')
  }
  const bytes = size > 0 ? new Uint8Array(await answer.arrayBuffer()) : await firstBytes(answer, LARGEST_PDF_BYTES + 1)
  if (bytes.byteLength > LARGEST_PDF_BYTES) throw refused('too-large')
  return bytes
}

async function written(pdf: Uint8Array, drawings: readonly PrintedDrawing[], byAgent: boolean): Promise<Uint8Array> {
  try {
    const bytes = await withDrawings(pdf, drawings)
    return byAgent ? withAiProvenanceXmp(bytes, aiProvenanceMarking({ composite: true })) : bytes
  } catch (error) {
    if (error instanceof TooMuchInk) throw refused('too-large')
    throw refused(error instanceof EncryptedPDFError ? 'protected' : 'unreadable')
  }
}

async function nameOf(version: DrawnVersion, documentId: string): Promise<string> {
  const changes = await getTranslations(documentChangesCopy)
  if (version.code) return changes('chip.index', { index: version.code })
  return version.documentId === documentId ? changes('chip.revision', { number: version.number }) : version.filename
}

export interface DrawingsPdf {
  filename: string
  bytes: Uint8Array
}

/** The plan as a PDF with the drawings of one version in it, and with those of older versions that were asked for, as the viewer shows them. */
export async function exportPlanDrawings(session: AuthorizedSession, documentId: string, { versionId, older }: DrawingsPdfQuery): Promise<DrawingsPdf> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const at = await placeOf(session, doc, versionId)
  if (!at) throw refused('unreadable')
  const reader = await shelfReaderFor(session, doc)
  const olderIds = new Set(older?.split(','))
  const versions = olderIds.size > 0 ? await drawnVersions(session, doc, reader, await loadOrganizationDirectory(session.organizationId)) : []
  const underneath = await Promise.all(
    [...olderIds].map(async (id) => {
      const version = versions.find((one) => one.versionId === id && id !== at.versionId)
      if (!version) throw new UnprocessableError('That version is not one of this plan with drawings on it.', { field: 'older', reason: 'not-this-document' })
      const rows = await allDrawings({ organizationId: session.organizationId, documentId: version.documentId, versionId: id }, reader)
      const tag = await nameOf(version, doc.id)
      return rows.map((row) => ({ row, tag, isOlder: true }))
    })
  )
  const own = (await allDrawings(at, reader)).map((row) => ({ row, tag: row.authorKind === AGENT_KIND ? PRODUCT_NAME : null, isOlder: false }))
  const drawings = [...underneath.flat(), ...own]
  if (drawings.length === 0) throw refused('no-drawings')
  const printed = drawings.map(({ row, tag, isOlder }): PrintedDrawing => ({ page: row.page, form: row.form, elements: row.elements, tag, isOlder }))
  const bytes = await written(await pagesOf(session, doc, at.versionId), printed, drawings.some(({ row }) => row.authorKind === AGENT_KIND))
  const t = await getTranslations(filesCopy)
  const filename = `${t('preview.drawings.pdfName', { name: splitDocumentName(documentDisplayName(doc)).stem })}.pdf`
  admitHandOver(filename, bytes)
  await recordDocumentAccess(session, doc, 'download', { asPdf: true, versionId: at.versionId })
  return { filename, bytes }
}
