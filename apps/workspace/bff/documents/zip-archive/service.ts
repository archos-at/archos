import 'server-only'
import { BadRequestError, FileMissingError, isApiError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { files } from '@/lib/files/client'
import type { FilesZipWanted } from '@/lib/files-contract/types.generated'
import { getAccessibleDocument } from '../access'
import { contentDisposition } from '../content-disposition'
import { answered, passedOn } from '../file-answers'
import { documentNameMatchKey } from '../name-match'
import { nextFreeDocumentName } from '../next-free-name'
import { drawPages, onceRead } from './drawn-pages'
import type { ZipEntry } from './paths'
import { planZip, ZipRefusedError } from './plan'
import { ZIP_REQUEST_FIELD, zipRequestSchema, type ZipChecked, type ZipRequest } from './zip-request'

export async function checkZipDownload(session: AuthorizedSession, request: ZipRequest): Promise<ZipChecked> {
  const plan = await planZip(session, request)
  return { files: plan.entries.length, pages: plan.entries.filter((entry) => entry.isPage).length, bytes: plan.bytes, filename: plan.name }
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

type Packed = ZipEntry & { file: string }

function packedPages(packed: readonly Packed[], drawnAs: ReadonlyMap<string, string>): FilesZipWanted['entries'] {
  const taken = new Set(packed.map(({ path }) => documentNameMatchKey(path)))
  return packed.map(({ documentId, isPage, file, path }) => {
    if (!isPage) return { file, path }
    const pdf = drawnAs.get(documentId)
    if (pdf) return { file: pdf, path }
    const asText = path.replace(/\.pdf$/, '.md')
    const free = taken.has(documentNameMatchKey(asText)) ? nextFreeDocumentName(asText, taken) : asText
    taken.add(documentNameMatchKey(free))
    return { file, path: free }
  })
}

export async function streamZipDownload(session: AuthorizedSession, request: ZipRequest, signal?: AbortSignal): Promise<Response> {
  const plan = await planZip(session, request)
  const packed: Packed[] = []
  let missing = 0
  for (const entry of plan.entries) {
    const file = await zipEntryIfReadable(session, entry.documentId)
    if (file === null) missing += 1
    else if (file !== 'unreadable') packed.push({ ...entry, file })
  }
  if (packed.length === 0 && missing > 0) throw new FileMissingError()
  if (packed.length === 0) throw new ZipRefusedError('nothing-to-download', 'There is no file here to download')

  const pages = await drawPages(session, packed.filter((entry) => entry.isPage).map((entry) => entry.documentId), signal)
  const wanted = { entries: packedPages(packed, pages.fileOf), directories: plan.directories }
  const archive = await answered(files.zip(session.organizationId, wanted, signal)).catch(async (error: unknown) => {
    await pages.forget()
    throw error
  })
  return passedOn(packed.some((entry) => entry.isPage) ? onceRead(archive, pages.forget) : archive, {
    'Content-Type': 'application/zip',
    'Content-Disposition': contentDisposition('attachment', plan.name),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  })
}
