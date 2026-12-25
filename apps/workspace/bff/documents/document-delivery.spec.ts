/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess: vi.fn(async () => undefined) }))
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: { link: vi.fn(), bytes: vi.fn(), thumbnail: vi.fn() },
}))
vi.mock('@/lib/bim/model-picture-store', () => ({
  MODEL_PICTURE_TYPE: 'image/webp',
  pictureOfDocument: vi.fn(),
  queueModelPicture: vi.fn(async () => undefined),
}))
vi.mock('./repository', () => ({
  folderIsInBin: vi.fn(async () => false),
  findDocumentInOrg: vi.fn(),
}))

import { ForbiddenError, NotFoundError, ServiceUnavailableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { requireProjectAccess } from '@/lib/authz/projects'
import { pictureOfDocument, queueModelPicture } from '@/lib/bim/model-picture-store'
import type { Document } from '@/lib/db/schema/documents'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { files, FilesRefusal } from '@/lib/files/client'
import type { FilesRefusalCode } from '@/lib/files-contract/types.generated'
import { buildDocumentImageUrl } from '@/lib/images/signed-image-url'
import { makeDocument } from '@/test-utils/db-fixtures'
import {
  getDocumentDownload,
  getDocumentPreview,
  getDocumentTextPreview,
  getDocumentThumbnail,
  streamDocumentFile,
  streamDocumentImage,
} from './document-delivery'
import { findDocumentInOrg } from './repository'

const session = {
  userId: 'user-1',
  email: 'user@example.com',
  organizationId: 'org-1',
  permissions: [],
} as unknown as AuthorizedSession

const FILE = '00000000-0000-4000-8000-0000000000f1'
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const KIB = 1024

const stored = (overrides: Partial<Document> = {}): Document =>
  makeDocument({
    id: 'doc-1',
    organizationId: 'org-1',
    projectId: 'proj-1',
    scope: 'project',
    fileId: FILE,
    filename: 'plan.pdf',
    contentType: 'application/pdf',
    fileSize: 1234,
    status: 'completed',
    screeningOutcome: 'clean',
    ...overrides,
  })

const holds = (doc: Document): void => void vi.mocked(findDocumentInOrg).mockResolvedValue(doc)

const signed = (variant: 'thumb' | 'original') =>
  new URL(buildDocumentImageUrl('org-1', 'user-1', 'doc-1', variant) as string, 'https://grid.test').searchParams

const refusal = (route: 'link' | 'bytes' | 'thumbnail', status: number, error: FilesRefusalCode): FilesRefusal =>
  new FilesRefusal(route, status, { error, message: error })

const bytesOf = (body: BodyInit | null, headers: Record<string, string> = {}, status = 200) =>
  vi.mocked(files.bytes).mockImplementation(async () => new Response(body, { status, headers }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', 'test-signing-secret')
  vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin', closed: false, readsBecauseClosed: false })
  holds(stored())
  vi.mocked(files.link).mockResolvedValue({ url: 'https://files.internal/link', expires: '2026-12-08T13:00:00Z' })
  bytesOf('%PDF-1.7', { 'content-length': '8' })
  vi.mocked(files.thumbnail).mockImplementation(async () => new Response('jpeg', { headers: { 'content-length': '4' } }))
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('getDocumentDownload', () => {
  it('answers a link of the file service to the original, as an attachment under the document’s name', async () => {
    holds(stored({ filename: 'Baubeschreibung.docx', contentType: DOCX }))

    const download = await getDocumentDownload(session, 'doc-1')

    expect(download).toEqual({
      downloadUrl: 'https://files.internal/link',
      filename: 'Baubeschreibung.docx',
      contentType: DOCX,
      fileSize: 1234,
    })
    expect(files.link).toHaveBeenCalledTimes(1)
    expect(files.link).toHaveBeenCalledWith('org-1', FILE, { form: 'original', name: 'Baubeschreibung.docx', seconds: 600 })
  })

  it('keeps the link alive for as long as the setting says', async () => {
    vi.stubEnv('DOCUMENT_LINK_TTL_SECONDS', '90')

    await getDocumentDownload(session, 'doc-1')

    expect(vi.mocked(files.link).mock.calls[0][2]).toMatchObject({ seconds: 90 })
  })

  it('answers the PDF form named after the original when asked for format=pdf, and records it as one', async () => {
    holds(stored({ filename: 'Baubeschreibung.docx', contentType: DOCX }))

    const download = await getDocumentDownload(session, 'doc-1', { format: 'pdf' })

    expect(download).toMatchObject({ filename: 'Baubeschreibung.pdf', contentType: 'application/pdf', fileSize: null })
    expect(files.link).toHaveBeenCalledWith('org-1', FILE, { form: 'pdf', name: 'Baubeschreibung.pdf', seconds: 600 })
    expect(recordDocumentAccess).toHaveBeenCalledWith(session, expect.objectContaining({ id: 'doc-1' }), 'download', { asPdf: true })
  })

  it('answers format=pdf for a stored PDF with the file itself', async () => {
    await expect(getDocumentDownload(session, 'doc-1', { format: 'pdf' })).resolves.toMatchObject({ filename: 'plan.pdf', fileSize: 1234 })
    expect(files.link).toHaveBeenCalledWith('org-1', FILE, expect.objectContaining({ form: 'original' }))
  })

  it('refuses format=pdf with 415 when the service has no PDF form of the file', async () => {
    holds(stored({ filename: 'notiz.txt', contentType: 'text/plain' }))
    vi.mocked(files.link).mockRejectedValue(refusal('link', 404, 'no_such_form'))

    await expect(getDocumentDownload(session, 'doc-1', { format: 'pdf' })).rejects.toMatchObject({
      status: 415,
      message: 'This file has no PDF form',
    })
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('says the file is missing when the service holds no such file, and 503 when it cannot be reached', async () => {
    vi.mocked(files.link).mockRejectedValue(refusal('link', 404, 'no_such_file'))
    await expect(getDocumentDownload(session, 'doc-1')).rejects.toMatchObject({ status: 410, code: 'FILE_MISSING' })

    vi.mocked(files.link).mockRejectedValue(refusal('link', 503, 'unavailable'))
    await expect(getDocumentDownload(session, 'doc-1')).rejects.toMatchObject({ status: 503 })
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('passes on a refusal that is a fault of this side as it is', async () => {
    const fault = refusal('link', 401, 'not_allowed')
    vi.mocked(files.link).mockRejectedValue(fault)

    await expect(getDocumentDownload(session, 'doc-1')).rejects.toBe(fault)
  })
})

describe('getDocumentTextPreview for a file that is no text', () => {
  it.each([
    ['plan.pdf', 'application/pdf', 'passage-read {"document":"doc-1",'],
    ['foto.png', 'image/png', 'document-read {"how":"visual","id":"doc-1"}'],
    ['haus.ifc', 'application/x-step', 'document-read {"how":"model","id":"doc-1"}'],
  ])('names what reads %s, with its own id', async (filename, contentType, call) => {
    holds(stored({ filename, contentType }))

    await expect(getDocumentTextPreview(session, 'doc-1')).rejects.toMatchObject({ status: 415, message: expect.stringContaining(call) })
  })
})

describe('getDocumentPreview', () => {
  it('links to a PDF as it is, shown in the browser', async () => {
    await expect(getDocumentPreview(session, 'doc-1')).resolves.toEqual({
      url: 'https://files.internal/link',
      contentType: 'application/pdf',
      filename: 'plan.pdf',
      imageUrl: null,
      rendition: false,
      sourceContentType: null,
    })
    expect(files.link).toHaveBeenCalledWith('org-1', FILE, { form: 'original', name: 'plan.pdf', inline: true, seconds: 3600 })
  })

  it('links to the PDF form of an office document and says what it was made from', async () => {
    holds(stored({ filename: 'Baubeschreibung.docx', contentType: DOCX }))

    await expect(getDocumentPreview(session, 'doc-1')).resolves.toMatchObject({
      contentType: 'application/pdf',
      rendition: true,
      sourceContentType: DOCX,
      filename: 'Baubeschreibung.docx',
    })
    expect(files.link).toHaveBeenCalledWith('org-1', FILE, { form: 'pdf', name: 'Baubeschreibung.pdf', inline: true, seconds: 3600 })
  })

  it('gives a screened image the optimizer URL beside its link', async () => {
    holds(stored({ filename: 'scan.png', contentType: 'image/png' }))

    const preview = await getDocumentPreview(session, 'doc-1')

    expect(preview.imageUrl).toMatch(/^\/api\/documents\/doc-1\/image\?/)
    expect(preview.rendition).toBe(false)
  })

  it('is the 415 it always was for a file with no PDF form', async () => {
    holds(stored({ filename: 'archive.zip', contentType: 'application/zip' }))
    vi.mocked(files.link).mockRejectedValue(refusal('link', 404, 'no_such_form'))

    await expect(getDocumentPreview(session, 'doc-1')).rejects.toMatchObject({
      status: 415,
      message: 'Preview not available for this file type',
    })
  })
})

describe('streamDocumentFile', () => {
  it('streams the PDF form of an office document, not the original, to the viewer', async () => {
    holds(stored({ filename: 'Baubeschreibung.docx', contentType: DOCX }))

    const response = await streamDocumentFile(session, 'doc-1')

    expect(files.bytes).toHaveBeenCalledWith('org-1', FILE, { form: 'pdf', range: undefined })
    expect(response.headers.get('Content-Type')).toBe('application/pdf')
    expect(response.headers.get('Content-Disposition')).toContain('Baubeschreibung.pdf')
    expect(await response.text()).toBe('%PDF-1.7')
  })

  it('answers the part of the file the viewer asked for', async () => {
    bytesOf('PDF-', { 'content-range': 'bytes 1-4/8', 'content-length': '4', 'accept-ranges': 'bytes' }, 206)

    const response = await streamDocumentFile(session, 'doc-1', { range: 'bytes=1-4' })

    expect(files.bytes).toHaveBeenCalledWith('org-1', FILE, { form: 'original', range: 'bytes=1-4' })
    expect(response.status).toBe(206)
    expect(response.headers.get('Content-Range')).toBe('bytes 1-4/8')
    expect(response.headers.get('Accept-Ranges')).toBe('bytes')
  })

  it('answers 415 when the service has no PDF form, and 416 for a range the file does not have', async () => {
    holds(stored({ filename: 'archive.zip', contentType: 'application/zip' }))
    vi.mocked(files.bytes).mockRejectedValue(refusal('bytes', 404, 'no_such_form'))
    await expect(streamDocumentFile(session, 'doc-1')).rejects.toMatchObject({ status: 415 })

    holds(stored())
    vi.mocked(files.bytes).mockRejectedValue(refusal('bytes', 416, 'unavailable'))
    await expect(streamDocumentFile(session, 'doc-1', { range: 'bytes=99-' })).rejects.toMatchObject({ status: 416 })
  })
})

describe('getDocumentTextPreview', () => {
  const text = (contentType: string) => stored({ id: 'doc-text', filename: 'katalog.csv', contentType })

  it('returns the bytes as text for a format the pane renders itself', async () => {
    holds(text('text/csv'))
    bytesOf('a;b\n1;2\n')

    await expect(getDocumentTextPreview(session, 'doc-text')).resolves.toEqual({
      text: 'a;b\n1;2\n',
      truncated: false,
      contentType: 'text/csv',
      filename: 'katalog.csv',
    })
  })

  it('reads a text type with a charset as that text type', async () => {
    holds(text('text/csv; charset=utf-8'))
    bytesOf('a;b\n')

    await expect(getDocumentTextPreview(session, 'doc-text')).resolves.toMatchObject({ text: 'a;b\n' })
  })

  it('refuses a content type it is not for, without asking for the file', async () => {
    holds(text('application/pdf'))

    await expect(getDocumentTextPreview(session, 'doc-text')).rejects.toMatchObject({ status: 415 })
    expect(files.bytes).not.toHaveBeenCalled()
  })

  it('never serves HTML, which would be script in a same-origin response', async () => {
    holds(text('text/html'))

    await expect(getDocumentTextPreview(session, 'doc-text')).rejects.toMatchObject({ status: 415 })
  })

  it('asks the file service for a bounded range, not for the whole file', async () => {
    holds(text('text/plain'))
    bytesOf('short')

    await getDocumentTextPreview(session, 'doc-text')

    expect(files.bytes).toHaveBeenCalledWith('org-1', FILE, { range: `bytes=0-${256 * KIB}` })
  })

  it('bounds the response and says it did, rather than cutting the file silently', async () => {
    holds(text('text/plain'))
    bytesOf('x'.repeat(256 * KIB) + '\nlast')

    const result = await getDocumentTextPreview(session, 'doc-text')

    expect(result.truncated).toBe(true)
    expect(result.text.length).toBeLessThanOrEqual(256 * KIB)
  })

  it('stops reading at its bound when the service answers a file without end', async () => {
    holds(text('text/plain'))
    let pulled = 0
    const chunk = new TextEncoder().encode('zeile\n'.repeat(4 * KIB))
    vi.mocked(files.bytes).mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            pulled += 1
            controller.enqueue(chunk)
          },
        })
      )
    )

    const result = await getDocumentTextPreview(session, 'doc-text')

    expect(result.truncated).toBe(true)
    expect(pulled).toBeLessThan(20)
  })

  it('previews a cp1252 CSV as its text, not as replacement glyphs', async () => {
    holds(text('text/csv'))
    bytesOf(Uint8Array.from([0x4d, 0x61, 0xdf, 0x3b, 0x48, 0xf6, 0x68, 0x65, 0x0a, 0x80, 0x0a]))

    const result = await getDocumentTextPreview(session, 'doc-text')

    expect(result.text).toBe('Maß;Höhe\n€\n')
  })

  it('keeps a UTF-8 file UTF-8 when the cut lands inside a character', async () => {
    holds(text('text/plain'))
    bytesOf('x'.repeat(256 * KIB - 4) + '\n' + 'ä'.repeat(4))

    const result = await getDocumentTextPreview(session, 'doc-text')

    expect(result.truncated).toBe(true)
    expect(result.text).toBe('x'.repeat(256 * KIB - 4))
    expect(result.text).not.toContain('Ã')
  })

  it('says the file is missing for a document whose file the service does not hold', async () => {
    holds(text('text/plain'))
    vi.mocked(files.bytes).mockRejectedValue(refusal('bytes', 404, 'no_such_file'))

    await expect(getDocumentTextPreview(session, 'doc-text')).rejects.toMatchObject({ status: 410, code: 'FILE_MISSING' })
  })
})

describe('getDocumentThumbnail', () => {
  it('answers the signed image URL without asking the file service, which the image route asks once', async () => {
    const { url } = await getDocumentThumbnail(session, 'doc-1')

    expect(url).toBe(buildDocumentImageUrl('org-1', 'user-1', 'doc-1', 'thumb'))
    expect(files.thumbnail).not.toHaveBeenCalled()
  })

  it('answers none while the document has not passed screening', async () => {
    holds(stored({ status: 'processing', screeningOutcome: null, createdBy: 'user-1' }))

    await expect(getDocumentThumbnail(session, 'doc-1')).resolves.toEqual({ url: null })
    expect(files.thumbnail).not.toHaveBeenCalled()
  })

  it('answers none when image URLs cannot be signed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubEnv('INTERNAL_API_TOKEN', '')

    await expect(getDocumentThumbnail(session, 'doc-1')).resolves.toEqual({ url: null })
  })
})

describe('streamDocumentImage', () => {
  it('404s an empty thumbnail', async () => {
    vi.mocked(files.thumbnail).mockResolvedValue(new Response(null, { headers: { 'content-length': '0' } }))

    await expect(streamDocumentImage('doc-1', signed('thumb'))).rejects.toBeInstanceOf(NotFoundError)
  })

  it('404s an image whose file is empty', async () => {
    holds(stored({ filename: 'scan.png', contentType: 'image/png' }))
    bytesOf(null, { 'content-length': '0' })

    await expect(streamDocumentImage('doc-1', signed('original'))).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('the thumbnail of a building model', () => {
  const PICTURE = '00000000-0000-4000-8000-0000000000f2'
  const TO_DRAW = { state: 'to_draw', modelId: 'model-1', runId: 'run-1' } as const
  const withModels = { ...session, featureFlags: [FEATURE_FLAGS.ifcModels] } as unknown as AuthorizedSession
  const model = (overrides: Partial<Document> = {}) => stored({ filename: 'Haus.IFC', contentType: 'application/x-step', ...overrides })

  beforeEach(() => {
    holds(model())
    vi.mocked(pictureOfDocument).mockResolvedValue({ state: 'drawn', fileId: PICTURE })
  })

  it('is the signed URL of its picture once that is drawn', async () => {
    const { url, pending } = await getDocumentThumbnail(withModels, 'doc-1')

    expect(url).toContain('/api/documents/doc-1/image')
    expect(pending).toBeUndefined()
    expect(queueModelPicture).not.toHaveBeenCalled()
  })

  it('is asked for and announced while there is none yet', async () => {
    vi.mocked(pictureOfDocument).mockResolvedValue(TO_DRAW)

    expect(await getDocumentThumbnail(withModels, 'doc-1')).toEqual({ url: null, pending: true })
    expect(queueModelPicture).toHaveBeenCalledWith('org-1', 'doc-1', TO_DRAW)
  })

  it('is none, and nothing to wait for, when the model has no picture', async () => {
    vi.mocked(pictureOfDocument).mockResolvedValue({ state: 'none' })

    expect(await getDocumentThumbnail(withModels, 'doc-1')).toEqual({ url: null })
    expect(queueModelPicture).not.toHaveBeenCalled()
  })

  it('is not asked for without the models feature, or before the file passed screening', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    expect(await getDocumentThumbnail({ ...withModels, featureFlags: [] }, 'doc-1')).toEqual({ url: null })
    holds(model({ status: 'quarantined' }))
    expect(await getDocumentThumbnail(withModels, 'doc-1')).toEqual({ url: null })
    expect(pictureOfDocument).not.toHaveBeenCalled()
  })

  it('streams the picture, never the model', async () => {
    bytesOf('webp', { 'content-length': '4' })

    const response = await streamDocumentImage('doc-1', signed('thumb'))

    expect(response.headers.get('content-type')).toBe('image/webp')
    expect(await response.text()).toBe('webp')
    expect(vi.mocked(files.bytes).mock.calls.map(([, fileId]) => fileId)).toEqual([PICTURE])
    expect(files.thumbnail).not.toHaveBeenCalled()
  })

  it('404s a picture that is gone since its URL was signed', async () => {
    vi.mocked(pictureOfDocument).mockResolvedValue({ state: 'none' })

    await expect(streamDocumentImage('doc-1', signed('thumb'))).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('the download log records what leaves', () => {
  it('records a download, with the row the access check returned', async () => {
    await getDocumentDownload(session, 'doc-1')

    expect(recordDocumentAccess).toHaveBeenCalledTimes(1)
    expect(recordDocumentAccess).toHaveBeenCalledWith(session, expect.objectContaining({ id: 'doc-1' }), 'download', { asPdf: false })
  })

  it('records a preview', async () => {
    await getDocumentPreview(session, 'doc-1')

    expect(recordDocumentAccess).toHaveBeenCalledWith(session, expect.objectContaining({ id: 'doc-1' }), 'preview')
  })

  it('records the PDF stream once the service answered', async () => {
    await streamDocumentFile(session, 'doc-1')

    expect(recordDocumentAccess).toHaveBeenCalledWith(session, expect.objectContaining({ id: 'doc-1' }), 'pdf')
  })

  it('records every part of a file a viewer fetches in ranges', async () => {
    await streamDocumentFile(session, 'doc-1', { range: 'bytes=0-3' })
    await streamDocumentFile(session, 'doc-1', { range: 'bytes=4-7' })

    expect(recordDocumentAccess).toHaveBeenCalledTimes(2)
  })

  it('records a text preview once the bytes were read', async () => {
    holds(stored({ id: 'doc-txt', filename: 'a.csv', contentType: 'text/csv' }))
    bytesOf('a;b')

    await getDocumentTextPreview(session, 'doc-txt')

    expect(recordDocumentAccess).toHaveBeenCalledWith(session, expect.objectContaining({ id: 'doc-txt' }), 'text')
  })

  it('records nothing for a request it refused', async () => {
    holds(stored({ id: 'doc-bin', contentType: 'application/zip' }))
    vi.mocked(files.link).mockRejectedValue(refusal('link', 404, 'no_such_form'))
    vi.mocked(files.bytes).mockRejectedValue(refusal('bytes', 404, 'no_such_form'))
    await expect(getDocumentPreview(session, 'doc-bin')).rejects.toMatchObject({ status: 415 })
    await expect(getDocumentTextPreview(session, 'doc-bin')).rejects.toMatchObject({ status: 415 })
    await expect(streamDocumentFile(session, 'doc-bin')).rejects.toMatchObject({ status: 415 })

    vi.mocked(files.link).mockRejectedValue(refusal('link', 404, 'no_such_file'))
    await expect(getDocumentDownload(session, 'doc-bin')).rejects.toMatchObject({ status: 410, code: 'FILE_MISSING' })

    vi.mocked(requireProjectAccess).mockRejectedValue(new ForbiddenError())
    await expect(getDocumentDownload(session, 'doc-1')).rejects.toBeInstanceOf(ForbiddenError)

    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })

  it('does not hand the link over when the log refuses (a folder with its own list)', async () => {
    vi.mocked(recordDocumentAccess).mockRejectedValueOnce(new ServiceUnavailableError('not recorded'))

    await expect(getDocumentDownload(session, 'doc-1')).rejects.toMatchObject({ status: 503 })
  })

  it('lets go of the stream it already holds when the log refuses', async () => {
    let cancelled = false
    vi.mocked(files.bytes).mockResolvedValue(new Response(new ReadableStream<Uint8Array>({ cancel: () => void (cancelled = true) })))
    vi.mocked(recordDocumentAccess).mockRejectedValueOnce(new ServiceUnavailableError('not recorded'))

    await expect(streamDocumentFile(session, 'doc-1')).rejects.toMatchObject({ status: 503 })
    expect(cancelled).toBe(true)
  })
})
