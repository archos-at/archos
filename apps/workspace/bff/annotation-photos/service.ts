import 'server-only'
import { randomUUID } from 'node:crypto'
import { BadRequestError, ForbiddenError, NotFoundError, ServiceUnavailableError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { PERSON, requireWritableDocument, type AnnotationActor } from '@/lib/annotations/annotation-access'
import { announce } from '@/lib/annotations/annotation-events'
import { bestEffortInBackground } from '@/lib/best-effort'
import type { AnnotationPhotoRow, PhotoScan } from '@/lib/db/schema/annotation-photos'
import type { Document } from '@/lib/db/schema/documents'
import { withTenant } from '@/lib/db/tenant-context'
import { getAccessibleDocument } from '@/lib/documents/access'
import { findReview } from '@/lib/drawing-reviews/repository'
import { readBlob, storeBlob } from '@/lib/files/blobs'
import { homeOf, type Housed } from '@/lib/files/home'
import { engineLabel } from '@/lib/inbound-mail/malware-scan'
import { scanForMalware } from '@/lib/malware-scan/client'
import { discardPhotoFiles, photoViewOf } from './attach'
import { admitPhoto, admitThumbnail, REFUSAL_MESSAGES } from './intake'
import { mayReadAnnotationPhoto, type PhotoReader } from './read-check'
import { deleteOwnPhoto, deleteStaleDrafts, findPhotoWithItem, insertDraftPhoto, TooManyDraftsError } from './repository'
import {
  MAX_DRAFT_PHOTOS,
  type AnnotationPhotoType,
  type AnnotationPhotoView,
  type PhotoRefusal,
  type PhotoSize,
} from './wire'

const PHOTO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const IMAGE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
}

const refusal = (reason: PhotoRefusal) =>
  reason === 'unscanned'
    ? new ServiceUnavailableError(REFUSAL_MESSAGES[reason], { reason })
    : new UnprocessableError(REFUSAL_MESSAGES[reason], { field: 'file', reason })

const unknownPhoto = () => new NotFoundError('Unknown photo.')

const UNSENT_DRAFT_LIFETIME_MS = 24 * 60 * 60 * 1000

export type PhotoDocument = Pick<Document, 'id' | 'organizationId'> & Housed

/** A guest of the document's review round, as the guest's session knows them (ADR-0210). */
export interface PhotoGuest {
  doc: PhotoDocument
  guestId: string
}

interface Adder {
  doc: PhotoDocument
  addedBy: string
  fromOutside: boolean
}

async function bytesOf(part: FormDataEntryValue | null, field: string): Promise<Uint8Array | null> {
  if (part === null) return null
  if (!(part instanceof File)) throw new BadRequestError(`The form's \`${field}\` must be a file.`)
  return new Uint8Array(await part.arrayBuffer())
}

async function admitted(bytes: Uint8Array, fromOutside: boolean): Promise<{ scan: PhotoScan; scanEngine: string | null }> {
  if (!fromOutside) return { scan: 'not_required', scanEngine: null }
  const verdict = await scanForMalware(bytes)
  if (verdict.status === 'clean') return { scan: 'clean', scanEngine: engineLabel(verdict) }
  if (verdict.status === 'infected') throw refusal('malware')
  console.warn(`[annotation photos] a guest's photo could not be scanned (${verdict.failure}); it was not added`)
  throw refusal('unscanned')
}

async function storeDraft(adder: Adder, form: FormData): Promise<AnnotationPhotoView> {
  const photo = await bytesOf(form.get('file'), 'file')
  if (!photo) throw new BadRequestError('The form needs a `file`: the photo.')
  const thumbnail = await bytesOf(form.get('thumbnail'), 'thumbnail')
  const kind = await admitPhoto(photo)
  if (!kind.ok) throw refusal(kind.reason)
  const small = thumbnail ? await admitThumbnail(thumbnail) : null
  if (small && !small.ok) throw refusal(small.reason)
  const scanned = await admitted(photo, adder.fromOutside)
  if (thumbnail && adder.fromOutside) await admitted(thumbnail, true)

  const stale = await deleteStaleDrafts(adder.doc.organizationId, adder.doc.id, adder.addedBy, new Date(Date.now() - UNSENT_DRAFT_LIFETIME_MS))
  if (stale.length > 0) bestEffortInBackground('discard photos left unsent', () => discardPhotoFiles(stale))

  const organizationId = adder.doc.organizationId
  const home = homeOf(adder.doc)
  const fileId = await storeBlob(organizationId, { home, contentType: kind.contentType, bytes: photo })
  let thumbnailFileId: string | null = null
  try {
    if (thumbnail && small?.ok) thumbnailFileId = await storeBlob(organizationId, { home, contentType: small.contentType, bytes: thumbnail })
    const row = await insertDraftPhoto(
      {
        id: randomUUID(),
        organizationId,
        documentId: adder.doc.id,
        addedBy: adder.addedBy,
        fileId,
        contentType: kind.contentType,
        bytes: photo.byteLength,
        thumbnailFileId,
        thumbnailContentType: small?.ok && thumbnailFileId ? small.contentType : null,
        thumbnailBytes: thumbnailFileId && thumbnail ? thumbnail.byteLength : null,
        ...scanned,
      },
      MAX_DRAFT_PHOTOS
    )
    return photoViewOf(row)
  } catch (error) {
    await discardPhotoFiles([{ organizationId, fileId, thumbnailFileId }])
    if (error instanceof TooManyDraftsError) throw refusal('too-many-drafts')
    throw error
  }
}

export async function addAnnotationPhoto(session: AuthorizedSession, documentId: string, form: FormData): Promise<{ photo: AnnotationPhotoView }> {
  const doc = await requireWritableDocument(session, documentId)
  return { photo: await storeDraft({ doc, addedBy: session.userId, fromOutside: false }, form) }
}

async function isRoundGuest(doc: Pick<Document, 'id' | 'organizationId'>, guestId: string, { open }: { open: boolean }): Promise<boolean> {
  const review = await findReview(doc.organizationId, doc.id)
  if (!review || (open && review.closedAt)) return false
  return review.people.some((person) => person.external && person.personId === guestId)
}

export async function addGuestAnnotationPhoto(guest: PhotoGuest, form: FormData): Promise<{ photo: AnnotationPhotoView }> {
  return withTenant({ organizationId: guest.doc.organizationId }, async () => {
    if (!(await isRoundGuest(guest.doc, guest.guestId, { open: true }))) throw new ForbiddenError('Only a guest of the open review adds photos here.')
    return { photo: await storeDraft({ doc: guest.doc, addedBy: guest.guestId, fromOutside: true }, form) }
  })
}

/** The one read check, office and guest alike: who sees the annotation, a draft only its adder; office readers passed the document's first. */
export async function readableAnnotationPhoto(
  doc: Pick<Document, 'id' | 'organizationId'>,
  reader: PhotoReader,
  photoId: string
): Promise<AnnotationPhotoRow | null> {
  if (!PHOTO_ID.test(photoId)) return null
  return withTenant({ organizationId: doc.organizationId }, async () => {
    const found = await findPhotoWithItem(doc.organizationId, doc.id, photoId.toLowerCase())
    if (!found) return null
    if (reader.kind === 'guest' && !(await isRoundGuest(doc, reader.guestId, { open: false }))) return null
    return mayReadAnnotationPhoto(reader, { addedBy: found.photo.addedBy, sharedWith: found.sharedWith }) ? found.photo : null
  })
}

/** A photo whose writer made no small copy answers the photo itself. */
export async function photoBytesResponse(photo: AnnotationPhotoRow, size: PhotoSize): Promise<Response> {
  const small = size === 'thumbnail' && photo.thumbnailFileId && photo.thumbnailContentType
  const fileId = small ? (photo.thumbnailFileId as string) : photo.fileId
  const contentType = small ? (photo.thumbnailContentType as AnnotationPhotoType) : photo.contentType
  const bytes = await readBlob(photo.organizationId, fileId)
  if (!bytes) throw unknownPhoto()
  return new Response(bytes as BodyInit, {
    headers: {
      ...IMAGE_HEADERS,
      'Content-Type': contentType,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, max-age=86400, immutable',
    },
  })
}

export async function annotationPhotoResponse(
  session: AuthorizedSession,
  documentId: string,
  photoId: string,
  size: PhotoSize
): Promise<Response> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  const photo = await readableAnnotationPhoto(doc, { kind: 'office', userId: session.userId }, photoId)
  if (!photo) throw unknownPhoto()
  return photoBytesResponse(photo, size)
}

export async function guestAnnotationPhotoResponse(guest: PhotoGuest, photoId: string, size: PhotoSize): Promise<Response> {
  const photo = await readableAnnotationPhoto(guest.doc, { kind: 'guest', guestId: guest.guestId }, photoId)
  if (!photo) throw unknownPhoto()
  return photoBytesResponse(photo, size)
}

async function removeOwn(doc: PhotoDocument, addedBy: string, photoId: string): Promise<AnnotationPhotoRow> {
  if (!PHOTO_ID.test(photoId)) throw unknownPhoto()
  const found = await findPhotoWithItem(doc.organizationId, doc.id, photoId.toLowerCase())
  if (!found) throw unknownPhoto()
  if (found.photo.addedBy !== addedBy) throw new ForbiddenError('Only who added a photo can remove it.')
  const gone = await deleteOwnPhoto(doc.organizationId, doc.id, found.photo.id, addedBy)
  if (!gone) throw unknownPhoto()
  bestEffortInBackground('discard a removed annotation photo', () => discardPhotoFiles([gone]))
  return gone
}

export async function removeAnnotationPhoto(
  session: AuthorizedSession,
  documentId: string,
  photoId: string,
  actor: AnnotationActor = PERSON
): Promise<null> {
  const doc = await requireWritableDocument(session, documentId)
  const gone = await removeOwn(doc, session.userId, photoId)
  if (gone.annotationId) announce(session, doc.id, [gone.annotationId], 'updated', actor)
  return null
}

export async function removeGuestAnnotationPhoto(guest: PhotoGuest, photoId: string): Promise<{ annotationId: string | null }> {
  return withTenant({ organizationId: guest.doc.organizationId }, async () => {
    if (!(await isRoundGuest(guest.doc, guest.guestId, { open: true }))) throw new ForbiddenError('Only a guest of the open review removes photos here.')
    const gone = await removeOwn(guest.doc, guest.guestId, photoId)
    return { annotationId: gone.annotationId }
  })
}
