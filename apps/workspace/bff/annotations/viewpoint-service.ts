import 'server-only'
import { randomUUID } from 'node:crypto'
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { fileTypeFromBuffer } from 'file-type'
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { AnnotationViewpointRow } from '@/lib/db/schema/annotation-viewpoints'
import type { Document } from '@/lib/db/schema/documents'
import { getAccessibleDocument } from '@/lib/documents/access'
import { findBimModelByDocument } from '@/lib/bim/model-queries'
import { internalRead } from '@/lib/documents/document-reader'
import { s3Client } from '@/lib/s3'
import { resolveDocumentBucket } from '@/lib/storage/bucket'
import { requireWritableDocument } from './annotation-access'
import { findDocumentAnnotation } from './repository'
import { findViewpoint, setSnapshotOnce, viewpointsOf } from './viewpoint-repository'
import { viewpointViewOf } from './viewpoint-view'
import { annotationViewpointPrefix, MAX_SNAPSHOT_BYTES, MAX_SNAPSHOT_EDGE_PX, SNAPSHOT_TYPES, type SnapshotType, type ViewpointResponse, type ViewpointView } from './viewpoint-wire'

const EXTENSIONS: Record<SnapshotType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png' }

const IMAGE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
}

const noView = () => new NotFoundError('This annotation has no view of a model.')

/** The caller has read the document already; only one a model was read from takes a view. */
export async function requireModelDocument(session: AuthorizedSession, doc: Document): Promise<void> {
  const model = await findBimModelByDocument(doc.id, session.organizationId, internalRead('reloaded'))
  if (!model) throw new UnprocessableError('Only a building model takes an annotation on a view.', { field: 'viewpoint', reason: 'not-a-model' })
}

async function markOnView(session: AuthorizedSession, doc: Document, annotationId: string) {
  const record = await findDocumentAnnotation(session.organizationId, doc.id, annotationId)
  if (!record) throw new NotFoundError()
  if (record.anchor !== 'view') throw noView()
  return record
}

export async function readViewpoint(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string,
  viewpointId?: string
): Promise<ViewpointResponse> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  await markOnView(session, doc, annotationId)
  const row = await findViewpoint(session.organizationId, annotationId, viewpointId)
  if (!row) throw noView()
  return { viewpoint: viewpointViewOf(row) }
}

export async function listViewpoints(session: AuthorizedSession, documentId: string, annotationId: string): Promise<{ viewpoints: ViewpointView[] }> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  await markOnView(session, doc, annotationId)
  return { viewpoints: (await viewpointsOf(session.organizationId, annotationId)).map(viewpointViewOf) }
}

export interface AdmittedSnapshot {
  contentType: SnapshotType
  bytes: Uint8Array
}

const isSnapshotType = (value: string | undefined): value is SnapshotType => (SNAPSHOT_TYPES as readonly string[]).includes(value ?? '')

function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.byteLength < 24) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return { width: view.getUint32(16), height: view.getUint32(20) }
}

function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  let at = 2
  while (at + 9 < bytes.byteLength) {
    if (bytes[at] !== 0xff) return null
    const marker = bytes[at + 1]
    const length = (bytes[at + 2] << 8) | bytes[at + 3]
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isFrame) return { height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8] }
    at += 2 + length
  }
  return null
}

export type SnapshotRefusal = 'empty' | 'too-large' | 'not-an-image' | 'too-wide'

/** The bytes decide the type; the picture is at most 1500 px on its longer side, as BCF recommends. */
export async function admitSnapshot(bytes: Uint8Array): Promise<{ ok: true; snapshot: AdmittedSnapshot } | { ok: false; reason: SnapshotRefusal }> {
  if (bytes.byteLength === 0) return { ok: false, reason: 'empty' }
  if (bytes.byteLength > MAX_SNAPSHOT_BYTES) return { ok: false, reason: 'too-large' }
  const sniffed = (await fileTypeFromBuffer(bytes))?.mime
  if (!isSnapshotType(sniffed)) return { ok: false, reason: 'not-an-image' }
  const size = sniffed === 'image/png' ? pngSize(bytes) : jpegSize(bytes)
  if (!size || size.width < 1 || size.height < 1) return { ok: false, reason: 'not-an-image' }
  if (Math.max(size.width, size.height) > MAX_SNAPSHOT_EDGE_PX) return { ok: false, reason: 'too-wide' }
  return { ok: true, snapshot: { contentType: sniffed, bytes } }
}

const SNAPSHOT_REFUSALS: Record<SnapshotRefusal, string> = {
  empty: 'The snapshot is empty.',
  'too-large': `A snapshot can be at most ${MAX_SNAPSHOT_BYTES / 1_000_000} MB.`,
  'not-an-image': 'A snapshot must be a JPEG or PNG image.',
  'too-wide': `A snapshot can be at most ${MAX_SNAPSHOT_EDGE_PX} px on its longer side.`,
}

/** Store a viewpoint's picture once; the row is immutable otherwise. Answers false when it already had one. */
export async function storeSnapshot(
  doc: Pick<Document, 'id' | 'organizationId' | 'storageBucket'>,
  viewpoint: Pick<AnnotationViewpointRow, 'id'>,
  snapshot: AdmittedSnapshot
): Promise<boolean> {
  const bucket = resolveDocumentBucket(doc.storageBucket)
  const key = `${annotationViewpointPrefix(doc.organizationId, doc.id)}${viewpoint.id}-${randomUUID()}.${EXTENSIONS[snapshot.contentType]}`
  await s3Client.send(
    new PutObjectCommand({ Bucket: bucket, Key: key, Body: snapshot.bytes, ContentLength: snapshot.bytes.byteLength, ContentType: snapshot.contentType })
  )
  const stored = await setSnapshotOnce(doc.organizationId, viewpoint.id, {
    bucket,
    key,
    contentType: snapshot.contentType,
    bytes: snapshot.bytes.byteLength,
  })
  if (!stored) await s3Client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined)
  return stored
}

export async function addViewpointSnapshot(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string,
  form: FormData
): Promise<ViewpointResponse> {
  const doc = await requireWritableDocument(session, documentId)
  const record = await markOnView(session, doc, annotationId)
  const part = form.get('file')
  if (!(part instanceof File)) throw new BadRequestError('The form needs a `file`: the snapshot.')
  const viewpoint = await findViewpoint(session.organizationId, annotationId)
  if (!viewpoint) throw noView()
  if (viewpoint.createdBy !== session.userId && record.createdBy !== session.userId) {
    throw new ForbiddenError('Only who set the view adds its snapshot.')
  }
  if (viewpoint.snapshotKey) throw new ConflictError('This view has its snapshot already.')
  const admitted = await admitSnapshot(new Uint8Array(await part.arrayBuffer()))
  if (!admitted.ok) throw new UnprocessableError(SNAPSHOT_REFUSALS[admitted.reason], { field: 'file', reason: admitted.reason })
  if (!(await storeSnapshot(doc, viewpoint, admitted.snapshot))) throw new ConflictError('This view has its snapshot already.')
  const stored = await findViewpoint(session.organizationId, annotationId, viewpoint.id)
  if (!stored) throw noView()
  return { viewpoint: viewpointViewOf(stored) }
}

const isMissing = (error: unknown): boolean => {
  const candidate = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } } | null
  return candidate?.name === 'NoSuchKey' || candidate?.$metadata?.httpStatusCode === 404
}

export async function snapshotBytes(row: AnnotationViewpointRow): Promise<Uint8Array | null> {
  if (!row.bucket || !row.snapshotKey) return null
  const object = await s3Client.send(new GetObjectCommand({ Bucket: row.bucket, Key: row.snapshotKey })).catch((error: unknown) => {
    if (isMissing(error)) return null
    throw error
  })
  return (await object?.Body?.transformToByteArray()) ?? null
}

export async function viewpointSnapshotResponse(
  session: AuthorizedSession,
  documentId: string,
  annotationId: string,
  viewpointId?: string
): Promise<Response> {
  const doc = await getAccessibleDocument(session, documentId, 'read')
  await markOnView(session, doc, annotationId)
  const row = await findViewpoint(session.organizationId, annotationId, viewpointId)
  const bytes = row ? await snapshotBytes(row) : null
  if (!row?.snapshotType || !bytes) throw new NotFoundError('This view has no snapshot.')
  return new Response(bytes as BodyInit, {
    headers: {
      ...IMAGE_HEADERS,
      'Content-Type': row.snapshotType,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': viewpointId ? 'private, max-age=86400, immutable' : 'private, no-cache',
    },
  })
}
