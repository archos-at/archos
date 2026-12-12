/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

const zip = vi.hoisted(() => vi.fn())
vi.mock('@/lib/files/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/files/client')>()),
  files: { zip },
}))
vi.mock('./plan', async () => {
  const { ApiError } = await import('@/lib/api/errors')
  return {
    planZip: vi.fn(),
    ZipRefusedError: class extends ApiError {
      constructor(reason: string, message: string) {
        super(reason === 'nothing-to-download' ? 422 : 413, 'ZIP_REFUSED', message, { reason })
      }
    },
  }
})
vi.mock('../access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/download-log/service', () => ({ recordDocumentAccess: vi.fn() }))

import { NotFoundError, ServiceUnavailableError } from '@/lib/api/errors'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { FilesRefusal } from '@/lib/files/client'
import { makeDocument } from '@/test-utils/db-fixtures'
import { getAccessibleDocument } from '../access'
import { planZip } from './plan'
import { checkZipDownload, streamZipDownload, zipRequestIn } from './service'
import type { ZipRequest } from './zip-request'

const session = { userId: 'user-1', email: 'lena@example.test', organizationId: 'org-1', permissions: [] } as unknown as AuthorizedSession

const FOLDER = '7c0e2a4b-1f3d-4e5a-8b6c-9d0e1f2a3b4c'
const REQUEST: ZipRequest = { scope: 'personal', folderId: FOLDER }
const FILE_A = '00000000-0000-4000-8000-0000000000a1'
const FILE_B = '00000000-0000-4000-8000-0000000000b2'

const stored = {
  a: makeDocument({ id: 'a', organizationId: 'org-1', fileId: FILE_A, filename: 'Grundriss.pdf' }),
  b: makeDocument({ id: 'b', organizationId: 'org-1', fileId: FILE_B, filename: 'Schnitt.pdf' }),
}

function archive(chunks: string[] = ['PK', 'more']): { response: Response; pulled: () => number; cancelled: () => boolean } {
  let pulled = 0
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[pulled]
      if (chunk === undefined) return controller.close()
      pulled += 1
      controller.enqueue(new TextEncoder().encode(chunk))
    },
    cancel() {
      cancelled = true
    },
  })
  return {
    response: new Response(body, { headers: { 'content-type': 'application/zip' } }),
    pulled: () => pulled,
    cancelled: () => cancelled,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(planZip).mockResolvedValue({
    name: 'Pläne.zip',
    bytes: 30,
    directories: ['Pläne', 'Pläne/Leer'],
    entries: [
      { documentId: 'a', path: 'Pläne/Grundriss.pdf', size: 10 },
      { documentId: 'b', path: 'Pläne/LP5/Schnitt.pdf', size: 20 },
    ],
  })
  vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => {
    const found = stored[id as keyof typeof stored]
    if (!found) throw new NotFoundError()
    return found
  })
  vi.mocked(recordDocumentAccess).mockResolvedValue(undefined)
  zip.mockImplementation(async () => archive().response)
})

describe('checkZipDownload', () => {
  it('answers how many files the archive would hold, their bytes and its name, and asks the file service nothing', async () => {
    expect(await checkZipDownload(session, REQUEST)).toEqual({ files: 2, bytes: 30, filename: 'Pläne.zip' })
    expect(planZip).toHaveBeenCalledWith(session, REQUEST)
    expect(zip).not.toHaveBeenCalled()
    expect(recordDocumentAccess).not.toHaveBeenCalled()
  })
})

describe('streamZipDownload', () => {
  it('has the file service pack each document’s file under its planned path, the empty folders too', async () => {
    const signal = new AbortController().signal
    const res = await streamZipDownload(session, REQUEST, signal)

    expect(zip).toHaveBeenCalledTimes(1)
    expect(zip).toHaveBeenCalledWith(
      'org-1',
      {
        entries: [
          { file: FILE_A, path: 'Pläne/Grundriss.pdf' },
          { file: FILE_B, path: 'Pläne/LP5/Schnitt.pdf' },
        ],
        directories: ['Pläne', 'Pläne/Leer'],
      },
      signal
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/zip')
    expect(res.headers.get('content-disposition')).toBe(`attachment; filename="Pl_ne.zip"; filename*=UTF-8''Pl%C3%A4ne.zip`)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(await res.text()).toBe('PKmore')
  })

  it('passes the archive on as it arrives, never holding it whole', async () => {
    const sent = archive(Array.from({ length: 200 }, () => 'x'.repeat(1024)))
    zip.mockResolvedValue(sent.response)

    const res = await streamZipDownload(session, REQUEST)
    const reader = res.body!.getReader()
    await reader.read()

    expect(sent.pulled()).toBeLessThan(10)
    await reader.cancel()
    expect(sent.cancelled()).toBe(true)
  })

  it('asks for each document as the caller and records it as a download before the file service is asked', async () => {
    await streamZipDownload(session, REQUEST)

    expect(vi.mocked(getAccessibleDocument).mock.calls.map((call) => [call[0], call[1]])).toEqual([
      [session, 'a'],
      [session, 'b'],
    ])
    expect(vi.mocked(recordDocumentAccess).mock.calls).toEqual([
      [session, stored.a, 'download'],
      [session, stored.b, 'download'],
    ])
    expect(vi.mocked(recordDocumentAccess).mock.invocationCallOrder[1]).toBeLessThan(zip.mock.invocationCallOrder[0])
  })

  it('leaves out a document that is gone since the selection was read, and records only what it packs', async () => {
    vi.mocked(getAccessibleDocument).mockImplementation(async (_session, id) => {
      if (id === 'a') throw new NotFoundError()
      return stored.b
    })

    await streamZipDownload(session, REQUEST)

    expect(zip.mock.calls[0][1].entries).toEqual([{ file: FILE_B, path: 'Pläne/LP5/Schnitt.pdf' }])
    expect(vi.mocked(recordDocumentAccess).mock.calls).toEqual([[session, stored.b, 'download']])
  })

  it('refuses when no document is left to pack, and asks the file service nothing', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new NotFoundError())

    await expect(streamZipDownload(session, REQUEST)).rejects.toMatchObject({ status: 422, details: { reason: 'nothing-to-download' } })
    expect(zip).not.toHaveBeenCalled()
  })

  it('hands nothing over when the download log refuses a document: the file service is never asked', async () => {
    vi.mocked(recordDocumentAccess)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ServiceUnavailableError('not recorded', { reason: 'download-log-unavailable' }))

    await expect(streamZipDownload(session, REQUEST)).rejects.toMatchObject({ status: 503, details: { reason: 'download-log-unavailable' } })
    expect(zip).not.toHaveBeenCalled()
  })

  it('says 503 while the file service cannot pack', async () => {
    zip.mockRejectedValue(new FilesRefusal('zip', 503, { error: 'unavailable', message: 'the store is down' }))

    await expect(streamZipDownload(session, REQUEST)).rejects.toMatchObject({ status: 503, details: { reason: 'files-unavailable' } })
  })

  it('says the file is missing when the file service holds one of the files no longer', async () => {
    zip.mockRejectedValue(new FilesRefusal('zip', 404, { error: 'no_such_file', message: 'no such file' }))

    await expect(streamZipDownload(session, REQUEST)).rejects.toMatchObject({ status: 410, code: 'FILE_MISSING' })
  })

  it('leaves out a document that names no file, unrecorded, and packs the rest', async () => {
    stored.b.fileId = null
    try {
      await streamZipDownload(session, REQUEST)

      expect(zip.mock.calls[0]?.[1]).toMatchObject({ entries: [{ file: FILE_A, path: 'Pläne/Grundriss.pdf' }] })
      expect(vi.mocked(recordDocumentAccess).mock.calls.map(([, document]) => document.id)).toEqual(['a'])
    } finally {
      stored.b.fileId = FILE_B
    }
  })

  it('says the file is missing when no document of the archive names one, and asks the file service nothing', async () => {
    stored.a.fileId = null
    stored.b.fileId = null
    try {
      await expect(streamZipDownload(session, REQUEST)).rejects.toMatchObject({ status: 410, code: 'FILE_MISSING' })
      expect(zip).not.toHaveBeenCalled()
    } finally {
      stored.a.fileId = FILE_A
      stored.b.fileId = FILE_B
    }
  })

  it('stops at an access error that is not a missing document', async () => {
    vi.mocked(getAccessibleDocument).mockRejectedValue(new ServiceUnavailableError('database down'))

    await expect(streamZipDownload(session, REQUEST)).rejects.toMatchObject({ status: 503 })
    expect(zip).not.toHaveBeenCalled()
  })
})

describe('zipRequestIn', () => {
  const form = (value?: string): FormData => {
    const data = new FormData()
    if (value !== undefined) data.set('request', value)
    return data
  }

  it('reads the request a browser form carries in its one field', () => {
    expect(zipRequestIn(form(JSON.stringify(REQUEST)))).toEqual(REQUEST)
  })

  it('refuses a missing field, text that is no JSON, and a request the route would not take', () => {
    expect(() => zipRequestIn(form())).toThrow(expect.objectContaining({ status: 400 }))
    expect(() => zipRequestIn(form('{'))).toThrow(expect.objectContaining({ status: 400 }))
    expect(() => zipRequestIn(form(JSON.stringify({ scope: 'project', folderId: FOLDER })))).toThrow(expect.objectContaining({ status: 400 }))
  })
})
