import 'server-only'
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { AuthorizedSession } from '@/lib/auth/types'
import { recordDocumentAccess } from '@/lib/download-log/service'
import { bucketAdminS3Client, s3Client, signingS3Client } from '@/lib/s3'
import { ensureTenantBucketChecked, resolveDocumentBucket } from '@/lib/storage/bucket'
import { getAccessibleDocument } from '../access'
import { contentDisposition } from '../content-disposition'

export interface ZipObject {
  bucket: string
  key: string
}

export interface ZipPart {
  partNumber: number
  etag: string
}

const URL_TTL_SECONDS = 600

export async function zipObjectFor(organizationId: string, jobId: string): Promise<ZipObject> {
  const bucket = await ensureTenantBucketChecked(bucketAdminS3Client, organizationId)
  return { bucket, key: `org/${organizationId}/zip-downloads/${jobId}.zip` }
}

export async function zipEntryOf(session: AuthorizedSession, documentId: string): Promise<ReadableStream<Uint8Array>> {
  const doc = await getAccessibleDocument(session, documentId)
  const object = await s3Client.send(new GetObjectCommand({ Bucket: resolveDocumentBucket(doc.storageBucket), Key: doc.storageKey }))
  if (!object.Body) throw new Error(`object storage returned no body for document ${documentId}`)
  await recordDocumentAccess(session, doc, 'download')
  return object.Body.transformToWebStream()
}

export function zipDownloadUrl(object: ZipObject, filename: string, secondsLeft: number): Promise<string> {
  return getSignedUrl(
    signingS3Client,
    new GetObjectCommand({
      Bucket: object.bucket,
      Key: object.key,
      ResponseContentDisposition: contentDisposition('attachment', filename),
      ResponseContentType: 'application/zip',
    }),
    { expiresIn: Math.max(60, Math.min(URL_TTL_SECONDS, Math.floor(secondsLeft))) }
  )
}

export async function beginZipUpload(object: ZipObject): Promise<string> {
  const created = await s3Client.send(
    new CreateMultipartUploadCommand({ Bucket: object.bucket, Key: object.key, ContentType: 'application/zip' })
  )
  if (!created.UploadId) throw new Error('object storage started no multipart upload')
  return created.UploadId
}

export async function putZipPart(object: ZipObject, uploadId: string, partNumber: number, body: Uint8Array): Promise<ZipPart> {
  const put = await s3Client.send(
    new UploadPartCommand({
      Bucket: object.bucket,
      Key: object.key,
      UploadId: uploadId,
      PartNumber: partNumber,
      Body: body,
      ContentLength: body.byteLength,
    })
  )
  return { partNumber, etag: put.ETag ?? '' }
}

export async function completeZipUpload(object: ZipObject, uploadId: string, parts: readonly ZipPart[]): Promise<void> {
  await s3Client.send(
    new CompleteMultipartUploadCommand({
      Bucket: object.bucket,
      Key: object.key,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts.map((part) => ({ PartNumber: part.partNumber, ETag: part.etag })) },
    })
  )
}

export async function abortZipUpload(object: ZipObject, uploadId: string): Promise<void> {
  await s3Client
    .send(new AbortMultipartUploadCommand({ Bucket: object.bucket, Key: object.key, UploadId: uploadId }))
    .catch((error: unknown) => console.warn(`[zip-download] could not abort the upload of ${object.key}:`, error))
}

export async function deleteZipObject(object: ZipObject): Promise<void> {
  await s3Client.send(new DeleteObjectCommand({ Bucket: object.bucket, Key: object.key }))
}
