/**
 * @vitest-environment node
 */
import type { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ForbiddenError, NotFoundError, ServiceUnavailableError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { AnnotationPhotoRow } from '@/lib/db/schema/annotation-photos'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/s3', () => ({ s3Client: { send: vi.fn() } }))
vi.mock('@/lib/storage/bucket', () => ({ resolveDocumentBucket: (bucket: string | null) => bucket ?? 'grid-documents' }))
vi.mock('@/lib/storage/discard', () => ({ discardObject: vi.fn(async () => undefined) }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/annotations/annotation-access', () => ({ PERSON: { kind: 'person' }, requireWritableDocument: vi.fn() }))
vi.mock('@/lib/annotations/annotation-events', () => ({ announce: vi.fn() }))
vi.mock('@/lib/drawing-reviews/repository', () => ({ findReview: vi.fn() }))
vi.mock('@/lib/malware-scan/client', () => ({ scanForMalware: vi.fn() }))
vi.mock('./repository', () => ({
  TooManyDraftsError: class TooManyDraftsError extends Error {},
  insertDraftPhoto: vi.fn(),
  deleteStaleDrafts: vi.fn(),
  findPhotoWithItem: vi.fn(),
  deleteOwnPhoto: vi.fn(),
}))

import { announce } from '@/lib/annotations/annotation-events'
import { requireWritableDocument } from '@/lib/annotations/annotation-access'
import { getAccessibleDocument } from '@/lib/documents/access'
import { findReview, type ReviewRecord } from '@/lib/drawing-reviews/repository'
import { scanForMalware } from '@/lib/malware-scan/client'
import { s3Client } from '@/lib/s3'
import { discardObject } from '@/lib/storage/discard'
import { PHOTO_BYTES } from './photo-bytes.fixtures'
import { deleteOwnPhoto, deleteStaleDrafts, findPhotoWithItem, insertDraftPhoto, TooManyDraftsError } from './repository'
import {
  addAnnotationPhoto,
  addGuestAnnotationPhoto,
  annotationPhotoResponse,
  guestAnnotationPhotoResponse,
  removeAnnotationPhoto,
} from './service'

const ORG = 'org_1'
const DOC_ID = '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e'
const PHOTO_ID = '2f1c6e0e-4f0a-4c53-9a3e-0f2b7d8f6a11'
const LENA = 'guest_6f1c3a2e-0b4d-4f6a-9c1e-2d3b4a5c6d7e'
const ENGINE = { version: 'ClamAV 1.5.4', signatures: 28157, signaturesPublishedAt: new Date('2026-12-04T06:00:00Z') }
const session = { userId: 'user_anna', organizationId: ORG, email: 'anna@office.test' } as AuthorizedSession
const doc = { id: DOC_ID, organizationId: ORG, storageBucket: 'grid-org-1', scope: 'project' } as Document
const guest = { doc, guestId: LENA }

const form = (parts: Record<string, Uint8Array>): FormData => {
  const data = new FormData()
  for (const [name, bytes] of Object.entries(parts)) data.append(name, new File([bytes as BlobPart], `${name}.bin`))
  return data
}

const row = (overrides: Partial<AnnotationPhotoRow> = {}): AnnotationPhotoRow => ({
  id: PHOTO_ID,
  organizationId: ORG,
  documentId: DOC_ID,
  annotationId: null,
  replyId: null,
  addedBy: 'user_anna',
  addedAt: new Date('2026-12-04T09:00:00Z'),
  attachedAt: null,
  bucket: 'grid-org-1',
  storageKey: `org/${ORG}/annotation-photos/${DOC_ID}/${PHOTO_ID}.jpg`,
  contentType: 'image/jpeg',
  bytes: 64,
  thumbnailKey: null,
  thumbnailContentType: null,
  thumbnailBytes: null,
  scan: 'not_required',
  scanEngine: null,
  ...overrides,
})

const round = (people: { personId: string; external: boolean }[], closedAt: Date | null = null) =>
  ({ closedAt, people }) as unknown as ReviewRecord

const sent = () => vi.mocked(s3Client.send).mock.calls.map(([command]) => command)

beforeEach(() => {
  vi.mocked(requireWritableDocument).mockResolvedValue(doc)
  vi.mocked(getAccessibleDocument).mockResolvedValue(doc)
  vi.mocked(insertDraftPhoto).mockImplementation(async (values) => row({ ...values, addedAt: new Date('2026-12-04T09:00:00Z') } as AnnotationPhotoRow))
  vi.mocked(s3Client.send).mockResolvedValue({} as never)
  vi.mocked(deleteStaleDrafts).mockResolvedValue([])
  vi.mocked(findReview).mockResolvedValue(round([{ personId: LENA, external: true }]))
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('a member adds a photo', () => {
  it('stores the photo and its small copy beside the document and keeps it as their draft', async () => {
    const { photo } = await addAnnotationPhoto(session, DOC_ID, form({ file: PHOTO_BYTES.jpeg, thumbnail: PHOTO_BYTES.webp }))

    expect(requireWritableDocument).toHaveBeenCalledWith(session, DOC_ID)
    const keys = sent().map((command) => (command as PutObjectCommand).input.Key)
    expect(keys).toEqual([
      expect.stringMatching(new RegExp(`^org/${ORG}/annotation-photos/${DOC_ID}/[0-9a-f-]{36}\\.jpg$`)),
      expect.stringMatching(new RegExp(`^org/${ORG}/annotation-photos/${DOC_ID}/[0-9a-f-]{36}_thumb\\.webp$`)),
    ])
    expect(vi.mocked(insertDraftPhoto).mock.calls[0]?.[0]).toMatchObject({
      organizationId: ORG,
      documentId: DOC_ID,
      addedBy: 'user_anna',
      bucket: 'grid-org-1',
      contentType: 'image/jpeg',
      thumbnailContentType: 'image/webp',
      scan: 'not_required',
    })
    expect(scanForMalware).not.toHaveBeenCalled()
    expect(photo).toEqual({ id: expect.any(String), addedBy: 'user_anna', addedAt: '2026-12-04T09:00:00.000Z' })
  })

  it('refuses a HEIC photo and a GIF before anything is stored', async () => {
    await expect(addAnnotationPhoto(session, DOC_ID, form({ file: PHOTO_BYTES.heic }))).rejects.toMatchObject({
      details: { reason: 'heic' },
    })
    await expect(addAnnotationPhoto(session, DOC_ID, form({ file: PHOTO_BYTES.gif }))).rejects.toBeInstanceOf(UnprocessableError)
    expect(s3Client.send).not.toHaveBeenCalled()
  })

  it('clears what the same person left unsent here for a day, bytes too', async () => {
    const left = row({ id: 'left-behind', storageKey: 'k/left.jpg', addedAt: new Date('2026-12-02T09:00:00Z') })
    vi.mocked(deleteStaleDrafts).mockResolvedValue([left])

    await addAnnotationPhoto(session, DOC_ID, form({ file: PHOTO_BYTES.jpeg }))

    const [org, documentId, addedBy, before] = vi.mocked(deleteStaleDrafts).mock.calls[0] ?? []
    expect([org, documentId, addedBy]).toEqual([ORG, DOC_ID, 'user_anna'])
    expect(Date.now() - (before as Date).getTime()).toBeGreaterThanOrEqual(24 * 60 * 60 * 1000)
    await vi.waitFor(() => expect(discardObject).toHaveBeenCalledWith('grid-org-1', 'k/left.jpg'))
  })

  it('takes back the bytes when the person already holds twelve unsent photos here', async () => {
    vi.mocked(insertDraftPhoto).mockRejectedValue(new TooManyDraftsError())

    await expect(addAnnotationPhoto(session, DOC_ID, form({ file: PHOTO_BYTES.png }))).rejects.toMatchObject({
      details: { reason: 'too-many-drafts' },
    })
    expect(discardObject).toHaveBeenCalledWith('grid-org-1', expect.stringMatching(/\.png$/))
  })
})

describe('a guest adds a photo', () => {
  it('scans the bytes from outside first and records the clean verdict', async () => {
    vi.mocked(scanForMalware).mockResolvedValue({ status: 'clean', engine: ENGINE })

    await addGuestAnnotationPhoto(guest, form({ file: PHOTO_BYTES.jpeg }))

    expect(scanForMalware).toHaveBeenCalledTimes(1)
    expect(vi.mocked(insertDraftPhoto).mock.calls[0]?.[0]).toMatchObject({ addedBy: LENA, scan: 'clean', scanEngine: 'ClamAV 1.5.4/28157' })
  })

  it('refuses an infected photo, and one no scanner could check, without storing either', async () => {
    vi.mocked(scanForMalware).mockResolvedValueOnce({ status: 'infected', signature: 'Eicar-Test-Signature', engine: ENGINE })
    await expect(addGuestAnnotationPhoto(guest, form({ file: PHOTO_BYTES.jpeg }))).rejects.toMatchObject({ details: { reason: 'malware' } })

    vi.mocked(scanForMalware).mockResolvedValueOnce({ status: 'failed', failure: 'not-configured', detail: 'unset', engine: null })
    await expect(addGuestAnnotationPhoto(guest, form({ file: PHOTO_BYTES.jpeg }))).rejects.toBeInstanceOf(ServiceUnavailableError)

    expect(s3Client.send).not.toHaveBeenCalled()
    expect(insertDraftPhoto).not.toHaveBeenCalled()
  })

  it('is refused once the round is closed, or for someone who is not its guest', async () => {
    vi.mocked(findReview).mockResolvedValueOnce(round([{ personId: LENA, external: true }], new Date()))
    await expect(addGuestAnnotationPhoto(guest, form({ file: PHOTO_BYTES.jpeg }))).rejects.toBeInstanceOf(ForbiddenError)

    vi.mocked(findReview).mockResolvedValueOnce(round([{ personId: 'guest_someone-else', external: true }]))
    await expect(addGuestAnnotationPhoto(guest, form({ file: PHOTO_BYTES.jpeg }))).rejects.toBeInstanceOf(ForbiddenError)
  })
})

describe('reading a photo', () => {
  const bytesBack = (bytes: Uint8Array) =>
    vi.mocked(s3Client.send).mockResolvedValue({ Body: { transformToByteArray: async () => bytes } } as never)

  it('answers an office reader of the document with the bytes, typed and kept from sniffing', async () => {
    vi.mocked(findPhotoWithItem).mockResolvedValue({ photo: row({ annotationId: 'ann_1', attachedAt: new Date() }), sharedWith: [] })
    bytesBack(PHOTO_BYTES.jpeg)

    const response = await annotationPhotoResponse({ ...session, userId: 'user_miriam' }, DOC_ID, PHOTO_ID, 'full')

    expect(getAccessibleDocument).toHaveBeenCalledWith(expect.anything(), DOC_ID, 'read')
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PHOTO_BYTES.jpeg)
  })

  it('refuses a guest the photo of an office-only annotation', async () => {
    vi.mocked(findPhotoWithItem).mockResolvedValue({ photo: row({ annotationId: 'ann_1', attachedAt: new Date() }), sharedWith: [] })

    await expect(guestAnnotationPhotoResponse(guest, PHOTO_ID, 'full')).rejects.toBeInstanceOf(NotFoundError)
    expect(s3Client.send).not.toHaveBeenCalled()
  })

  it('gives a guest the photo of an annotation shared with them, and its small copy where there is one', async () => {
    vi.mocked(findPhotoWithItem).mockResolvedValue({
      photo: row({ annotationId: 'ann_1', attachedAt: new Date(), thumbnailKey: 'k_thumb.webp', thumbnailContentType: 'image/webp', thumbnailBytes: 64 }),
      sharedWith: [LENA],
    })
    bytesBack(PHOTO_BYTES.webp)

    const response = await guestAnnotationPhotoResponse(guest, PHOTO_ID, 'thumbnail')

    expect((sent()[0] as GetObjectCommand).input.Key).toBe('k_thumb.webp')
    expect(response.headers.get('content-type')).toBe('image/webp')
  })

  it('refuses a guest who is not in the round, even for a shared photo', async () => {
    vi.mocked(findPhotoWithItem).mockResolvedValue({ photo: row({ annotationId: 'ann_1', attachedAt: new Date() }), sharedWith: ['*'] })
    vi.mocked(findReview).mockResolvedValue(round([]))

    await expect(guestAnnotationPhotoResponse(guest, PHOTO_ID, 'full')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('serves the photo itself for a small copy its writer did not make', async () => {
    vi.mocked(findPhotoWithItem).mockResolvedValue({ photo: row(), sharedWith: null })
    bytesBack(PHOTO_BYTES.jpeg)

    await annotationPhotoResponse(session, DOC_ID, PHOTO_ID, 'thumbnail')

    expect((sent()[0] as GetObjectCommand).input.Key).toBe(row().storageKey)
  })

  it('keeps an unsent photo from everyone but who added it', async () => {
    vi.mocked(findPhotoWithItem).mockResolvedValue({ photo: row(), sharedWith: null })

    await expect(annotationPhotoResponse({ ...session, userId: 'user_miriam' }, DOC_ID, PHOTO_ID, 'full')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('answers 404 for an id that is no photo id, without asking the database', async () => {
    await expect(annotationPhotoResponse(session, DOC_ID, 'not-a-uuid', 'full')).rejects.toBeInstanceOf(NotFoundError)
    expect(findPhotoWithItem).not.toHaveBeenCalled()
  })
})

describe('removing a photo', () => {
  it('removes one’s own photo from the thread, its bytes too, and tells the room', async () => {
    const attached = row({ annotationId: 'ann_1', attachedAt: new Date(), thumbnailKey: 'k_thumb.jpg', thumbnailContentType: 'image/jpeg', thumbnailBytes: 64 })
    vi.mocked(findPhotoWithItem).mockResolvedValue({ photo: attached, sharedWith: [] })
    vi.mocked(deleteOwnPhoto).mockResolvedValue(attached)

    await removeAnnotationPhoto(session, DOC_ID, PHOTO_ID)

    expect(deleteOwnPhoto).toHaveBeenCalledWith(ORG, DOC_ID, PHOTO_ID, 'user_anna')
    expect(announce).toHaveBeenCalledWith(session, DOC_ID, ['ann_1'], 'updated', { kind: 'person' })
    await vi.waitFor(() => expect(discardObject).toHaveBeenCalledWith('grid-org-1', 'k_thumb.jpg'))
    expect(discardObject).toHaveBeenCalledWith('grid-org-1', attached.storageKey)
  })

  it('refuses to remove somebody else’s photo', async () => {
    vi.mocked(findPhotoWithItem).mockResolvedValue({ photo: row({ addedBy: 'user_miriam' }), sharedWith: null })

    await expect(removeAnnotationPhoto(session, DOC_ID, PHOTO_ID)).rejects.toBeInstanceOf(ForbiddenError)
    expect(deleteOwnPhoto).not.toHaveBeenCalled()
  })
})
