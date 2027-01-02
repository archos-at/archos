/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const stageFile = vi.hoisted(() => vi.fn())
const forgetFile = vi.hoisted(() => vi.fn())
const files = vi.hoisted(() => ({ file: vi.fn() }))
const readBlob = vi.hoisted(() => vi.fn())
const admitFileBeforeReading = vi.hoisted(() => vi.fn())
const assertWithinStorageQuota = vi.hoisted(() => vi.fn())
const usableInternalSecret = vi.hoisted(() => vi.fn<() => string | null>(() => 'upload-link-secret'))
const links = vi.hoisted(() => {
  type Row = { organizationId: string; userId: string; expiresAt: Date; stagedAt: Date | null; filedAt: Date | null }
  const rows = new Map<string, Row>()
  return {
    rows,
    recordUploadLink: vi.fn(async (values: Row & { fileId: string }) => {
      rows.set(values.fileId, { ...values, stagedAt: null, filedAt: null })
    }),
    claimUploadLinkPut: vi.fn(async (organizationId: string, fileId: string, now: Date = new Date()) => {
      const row = rows.get(fileId)
      if (!row || row.organizationId !== organizationId) return 'unknown'
      if (row.stagedAt || row.expiresAt <= now) return 'used'
      row.stagedAt = now
      return 'claimed'
    }),
    releaseUploadLinkPut: vi.fn(async (_organizationId: string, fileId: string) => {
      const row = rows.get(fileId)
      if (row && !row.filedAt) row.stagedAt = null
    }),
    claimUploadLinkFiling: vi.fn(async (organizationId: string, userId: string, fileId: string) => {
      const row = rows.get(fileId)
      if (!row || row.organizationId !== organizationId || row.userId !== userId || !row.stagedAt || row.filedAt) return false
      row.filedAt = new Date()
      return true
    }),
    releaseUploadLinkFiling: vi.fn(async (_organizationId: string, fileId: string) => {
      const row = rows.get(fileId)
      if (row) row.filedAt = null
    }),
  }
})

vi.mock('@/lib/storage/admission', () => ({ UNKNOWN_CONTENT_TYPE: 'application/octet-stream', stageFile, forgetFile }))
vi.mock('@/lib/storage/service', () => ({ assertWithinStorageQuota }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/blobs', () => ({ readBlob }))
vi.mock('@/lib/internal-auth', () => ({ usableInternalSecret }))
vi.mock('./upload-admission', () => ({ admitFileBeforeReading }))
vi.mock('./upload-link-stagings', () => links)
vi.mock('@/lib/app-origin', () => ({ appOriginOf: () => 'https://app.example.test' }))

import { FilesRefusal } from '@/lib/files/client'
import type { AuthorizedSession } from '@/lib/auth/types'
import { expectKeysToRoll } from '@/lib/signing-keys.fixtures'
import { createHmac } from 'node:crypto'
import {
  forgetLinkedUpload,
  linkedUploadFile,
  mintUploadLink,
  receiveLinkedUpload,
  releaseLinkedUpload,
  uploadLinkSigningKey,
  uploadLinkToken,
  verifyUploadLinkToken,
} from './upload-links'

const session = { userId: 'user_01', organizationId: 'org_01' } as AuthorizedSession
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0)
const FILE_ID = '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b'
const claims = { organizationId: 'org_01', userId: 'user_01', fileId: FILE_ID, size: 9, media: 'application/pdf', exp: NOW / 1000 + 900 }

const put = (url: string, body: string, length = String(new TextEncoder().encode(body).byteLength)) =>
  new Request(url, { method: 'PUT', body, headers: { 'content-length': length } })

async function drained(stream: ReadableStream<Uint8Array>): Promise<void> {
  const reader = stream.getReader()
  while (!(await reader.read()).done);
}

const opened = (fileId: string, exp: number, organizationId = 'org_01', userId = 'user_01') =>
  links.rows.set(fileId, { organizationId, userId, expiresAt: new Date(exp * 1000), stagedAt: null, filedAt: null })

beforeEach(() => {
  vi.clearAllMocks()
  links.rows.clear()
  usableInternalSecret.mockReturnValue('upload-link-secret')
  stageFile.mockImplementation(async (_org: string, id: string, _home: string, bytes: { body: ReadableStream<Uint8Array>; length: number }) => {
    await drained(bytes.body)
    return { fileId: id, fileSize: bytes.length, contentHash: 'sha256:ab', contentType: 'application/pdf' }
  })
})

afterEach(() => vi.unstubAllEnvs())

describe('an upload link token', () => {
  it('outlives the move to a key of its own and a rotation of that key, and ends with the key it was signed with', async () => {
    await expectKeysToRoll(
      () => uploadLinkToken(claims),
      (token) => {
        try {
          return verifyUploadLinkToken(FILE_ID, token, NOW).fileId === FILE_ID
        } catch {
          return false
        }
      },
    )
  })

  it('reads back the claims it was made with', () => {
    expect(verifyUploadLinkToken(FILE_ID, uploadLinkToken(claims), NOW)).toEqual(claims)
  })

  it('is refused for another file, once expired, or altered', () => {
    const token = uploadLinkToken(claims)
    expect(() => verifyUploadLinkToken('00000000-0000-4000-8000-000000000000', token, NOW)).toThrow(/not valid or has expired/)
    expect(() => verifyUploadLinkToken(FILE_ID, token, NOW + 901_000)).toThrow(/not valid or has expired/)
    const [payload, signature] = token.split('.')
    const larger = Buffer.from(JSON.stringify({ ...claims, size: 9_000_000 })).toString('base64url')
    expect(() => verifyUploadLinkToken(FILE_ID, `${larger}.${signature}`, NOW)).toThrow(/not valid or has expired/)
    expect(() => verifyUploadLinkToken(FILE_ID, `${payload}.${'0'.repeat(64)}`, NOW)).toThrow(/not valid or has expired/)
    expect(() => verifyUploadLinkToken(FILE_ID, null, NOW)).toThrow(/not valid or has expired/)
  })

  it('is signed with a key of its own, derived from the internal secret, never the raw secret', () => {
    const token = uploadLinkToken(claims)
    const [payload, signature] = token.split('.')
    const withRawSecret = createHmac('sha256', 'upload-link-secret').update(`grid:upload-link:v1:${payload}`, 'utf8').digest('hex')
    expect(signature).not.toBe(withRawSecret)
    const withDerivedKey = createHmac('sha256', uploadLinkSigningKey('upload-link-secret'))
      .update(`grid:upload-link:v1:${payload}`, 'utf8')
      .digest('hex')
    expect(signature).toBe(withDerivedKey)
    expect(uploadLinkSigningKey('upload-link-secret').equals(Buffer.from('upload-link-secret'))).toBe(false)
  })

  it('is not made where no usable secret is configured', async () => {
    usableInternalSecret.mockReturnValue(null)
    await expect(mintUploadLink(session, new Request('http://door.internal/x'), { name: 'a.pdf', size: 3 })).rejects.toMatchObject({
      status: 503,
    })
  })
})

describe('mintUploadLink', () => {
  it('checks the file like an upload, then answers the PUT and the call that files it', async () => {
    const answer = await mintUploadLink(session, new Request('http://door.internal/api/documents/upload-links'), {
      name: 'Grundriss EG.pdf',
      size: 9,
      mimeType: 'application/pdf',
    }, NOW)

    expect(admitFileBeforeReading).toHaveBeenCalledWith(session, { filename: 'Grundriss EG.pdf', size: 9 })
    expect(assertWithinStorageQuota).toHaveBeenCalledWith('org_01', 9)
    expect(answer.put.method).toBe('PUT')
    expect(answer.put.url).toMatch(new RegExp(`^https://app\\.example\\.test/api/documents/upload-links/${answer.stagedFileId}\\?token=`))
    expect(answer.put.headers).toEqual({ 'Content-Type': 'application/pdf' })
    expect(answer.curl).toContain(answer.put.url)
    expect(answer.expiresAt).toBe(new Date(NOW + 900_000).toISOString())
    expect(answer.then).toMatchObject({
      operation: 'document-upload',
      input: { as: 'file', body: { fields: { stagedFileId: answer.stagedFileId, name: 'Grundriss EG.pdf' } } },
    })
    expect(links.recordUploadLink).toHaveBeenCalledWith({
      fileId: answer.stagedFileId,
      organizationId: 'org_01',
      userId: 'user_01',
      size: 9,
      expiresAt: new Date(NOW + 900_000),
    })
  })

  it('records nothing for a file the upload checks refuse', async () => {
    assertWithinStorageQuota.mockRejectedValueOnce(Object.assign(new Error('over quota'), { status: 413 }))
    await expect(mintUploadLink(session, new Request('http://door.internal/x'), { name: 'a.pdf', size: 3 }, NOW)).rejects.toThrow('over quota')
    expect(links.recordUploadLink).not.toHaveBeenCalled()
  })
})

describe('receiveLinkedUpload', () => {
  const url = (token: string) => `https://app.example.test/api/documents/upload-links/${FILE_ID}?token=${token}`
  const live = { ...claims, exp: Math.floor(Date.now() / 1000) + 900 }
  beforeEach(() => opened(FILE_ID, live.exp))

  it('stores exactly the signed bytes under the person’s own upload home', async () => {
    const received = await receiveLinkedUpload(put(url(uploadLinkToken(live)), '%PDF-1.7\n'), FILE_ID)
    expect(stageFile).toHaveBeenCalledWith('org_01', FILE_ID, 'upload.user_01', expect.objectContaining({ length: 9, contentType: 'application/pdf' }))
    expect(received).toMatchObject({ stagedFileId: FILE_ID, size: 9 })
  })

  it('refuses a Content-Length other than the signed size before storing anything', async () => {
    await expect(receiveLinkedUpload(put(url(uploadLinkToken(live)), '%PDF'), FILE_ID)).rejects.toMatchObject({ status: 400 })
    expect(stageFile).not.toHaveBeenCalled()
  })

  it('answers 409 when the file service already holds the bytes', async () => {
    stageFile.mockRejectedValueOnce(new FilesRefusal('upload', 409, { error: 'already_stored', message: 'stored' }))
    await expect(receiveLinkedUpload(put(url(uploadLinkToken(live)), '%PDF-1.7\n'), FILE_ID)).rejects.toMatchObject({ status: 409 })
  })

  it('stores once: a second PUT with the same still-valid token is refused before the file service is asked', async () => {
    const token = uploadLinkToken(live)
    await receiveLinkedUpload(put(url(token), '%PDF-1.7\n'), FILE_ID)
    await expect(receiveLinkedUpload(put(url(token), '%PDF-1.7\n'), FILE_ID)).rejects.toMatchObject({ status: 409 })
    expect(stageFile).toHaveBeenCalledTimes(1)
  })

  it('refuses a PUT after its staged copy was filed and forgotten, while the token is still valid', async () => {
    const token = uploadLinkToken(live)
    await receiveLinkedUpload(put(url(token), '%PDF-1.7\n'), FILE_ID)
    files.file.mockResolvedValueOnce({ id: FILE_ID, home: 'upload.user_01', media: 'application/pdf', size: 9, sha256: 'ab', created: '' })
    readBlob.mockResolvedValueOnce(new TextEncoder().encode('%PDF-1.7\n'))
    await linkedUploadFile(session, FILE_ID, 'Plan.pdf')
    await forgetLinkedUpload(session, FILE_ID)
    expect(forgetFile).toHaveBeenCalledWith('org_01', FILE_ID)

    await expect(receiveLinkedUpload(put(url(token), '%PDF-1.7\n'), FILE_ID)).rejects.toMatchObject({ status: 409 })
    expect(stageFile).toHaveBeenCalledTimes(1)
  })

  it('lets the PUT be tried again when storing failed', async () => {
    stageFile.mockRejectedValueOnce(new Error('connection reset'))
    const token = uploadLinkToken(live)
    await expect(receiveLinkedUpload(put(url(token), '%PDF-1.7\n'), FILE_ID)).rejects.toThrow('connection reset')
    expect(await receiveLinkedUpload(put(url(token), '%PDF-1.7\n'), FILE_ID)).toMatchObject({ stagedFileId: FILE_ID })
  })

  it('refuses a signed token no link was recorded for', async () => {
    links.rows.clear()
    await expect(receiveLinkedUpload(put(url(uploadLinkToken(live)), '%PDF-1.7\n'), FILE_ID)).rejects.toMatchObject({ status: 403 })
    expect(stageFile).not.toHaveBeenCalled()
  })

  it('refuses a request without a valid token', async () => {
    await expect(receiveLinkedUpload(put(url('nope'), '%PDF-1.7\n'), FILE_ID)).rejects.toMatchObject({ status: 403 })
    expect(stageFile).not.toHaveBeenCalled()
  })
})

describe('linkedUploadFile', () => {
  beforeEach(() => {
    opened(FILE_ID, NOW / 1000 + 900)
    links.rows.get(FILE_ID)!.stagedAt = new Date(NOW)
  })

  it('hands the staged bytes on as the named file, from the person’s own upload home only', async () => {
    files.file.mockResolvedValueOnce({ id: FILE_ID, home: 'upload.user_01', media: 'application/pdf', size: 4, sha256: 'ab', created: '' })
    readBlob.mockResolvedValueOnce(new TextEncoder().encode('%PDF'))
    const file = await linkedUploadFile(session, FILE_ID, 'Plan.pdf')
    expect(file.name).toBe('Plan.pdf')
    expect(file.type).toBe('application/pdf')
    expect(await file.text()).toBe('%PDF')
  })

  it('does not find a file staged by someone else, or one that is gone', async () => {
    files.file.mockResolvedValueOnce({ id: FILE_ID, home: 'upload.user_02', media: 'application/pdf', size: 4, sha256: 'ab', created: '' })
    await expect(linkedUploadFile(session, FILE_ID, 'Plan.pdf')).rejects.toMatchObject({ status: 404 })
    files.file.mockResolvedValueOnce(null)
    await expect(linkedUploadFile(session, FILE_ID, 'Plan.pdf')).rejects.toMatchObject({ status: 404 })
    expect(readBlob).not.toHaveBeenCalled()
  })

  it('files the staged copy once: a second filing while the first holds it finds nothing', async () => {
    const staged = { id: FILE_ID, home: 'upload.user_01', media: 'application/pdf', size: 4, sha256: 'ab', created: '' }
    files.file.mockResolvedValue(staged)
    readBlob.mockResolvedValue(new TextEncoder().encode('%PDF'))
    await linkedUploadFile(session, FILE_ID, 'Plan.pdf')
    await expect(linkedUploadFile(session, FILE_ID, 'Plan.pdf')).rejects.toMatchObject({ status: 404 })
    await releaseLinkedUpload(session, FILE_ID)
    expect(await linkedUploadFile(session, FILE_ID, 'Plan.pdf')).toBeInstanceOf(File)
  })
})
