import 'server-only'
import { BadRequestError, FileMissingError, isApiError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { files } from '@/lib/files/client'
import type { FilesZipWanted } from '@/lib/files-contract/types.generated'
import { getAccessibleDocument } from '../access'
import { contentDisposition } from '../content-disposition'
import { answered, passedOn } from '../file-answers'
import { planZip, ZipRefusedError } from './plan'
import { ZIP_REQUEST_FIELD, zipRequestSchema, type ZipChecked, type ZipRequest } from './zip-request'

export async function checkZipDownload(session: AuthorizedSession, request: ZipRequest): Promise<ZipChecked> {
  const plan = await planZip(session, request)
  return { files: plan.entries.length, bytes: plan.bytes, filename: plan.name }
}

export function zipRequestIn(form: FormData): ZipRequest {
  const field = form.get(ZIP_REQUEST_FIELD)
  let asked: unknown
  try {
    asked = typeof field === 'string' ? JSON.parse(field) : undefined
  } catch {
    asked = undefined
  }
  const parsed = zipRequestSchema.safeParse(asked)
  if (!parsed.success) throw new BadRequestError('Invalid request body', parsed.error.issues)
  return parsed.data
}

async function zipEntryOf(session: AuthorizedSession, documentId: string): Promise<string | null> {
  const document = await getAccessibleDocument(session, documentId)
  if (document.fileId === null) return null
  await recordDocumentAccess(session, document, 'download')
  return document.fileId
}

async function zipEntryIfReadable(session: AuthorizedSession, documentId: string): Promise<string | null | 'unreadable'> {
  try {
    return await zipEntryOf(session, documentId)
  } catch (error) {
    if (isApiError(error) && error.status === 404) return 'unreadable'
    throw error
  }
}

export async function streamZipDownload(session: AuthorizedSession, request: ZipRequest, signal?: AbortSignal): Promise<Response> {
  const plan = await planZip(session, request)
  const entries: FilesZipWanted['entries'] = []
  let missing = 0
  for (const entry of plan.entries) {
    const file = await zipEntryIfReadable(session, entry.documentId)
    if (file === null) missing += 1
    else if (file !== 'unreadable') entries.push({ file, path: entry.path })
  }
  if (entries.length === 0 && missing > 0) throw new FileMissingError()
  if (entries.length === 0) throw new ZipRefusedError('nothing-to-download', 'There is no file here to download')

  const archive = await answered(files.zip(session.organizationId, { entries, directories: plan.directories }, signal))
  return passedOn(archive, {
    'Content-Type': 'application/zip',
    'Content-Disposition': contentDisposition('attachment', plan.name),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  })
}
