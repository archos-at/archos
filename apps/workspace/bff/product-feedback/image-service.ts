import 'server-only'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { randomUUID } from 'node:crypto'
import { fileTypeFromBuffer } from 'file-type'
import { BadRequestError, NotFoundError, PayloadTooLargeError, UpstreamError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { can } from '@/lib/authz/decide'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { hasPlatformPermission } from '@/lib/authz/platform'
import type { ProductFeedbackImage } from '@/lib/db/schema/product-feedback'
import { withPlatformAccess } from '@/lib/db/tenant-context'
import { isSupportImageType, readSupportImage } from '@/lib/posthog-support/media'
import { PosthogSupportUnavailableError } from '@/lib/posthog-support/types'
import { bucketAdminS3Client, s3Client } from '@/lib/s3'
import { ensureTenantBucketChecked } from '@/lib/storage/bucket'
import { feedbackImagePath, isFeedbackImageId } from './feedback-images'
import {
  attachImagesToReport,
  countAttachableImages,
  getFeedbackImage,
  getOrganizationFeedbackImage,
  insertFeedbackImage,
} from './image-repository'
import { OFFICE_VIEW_PERMISSION } from './report-access'
import { supportConfig } from './support-config'
import { PRODUCT_FEEDBACK_IMAGE_BYTES_MAX, type UploadedFeedbackImageView } from './types'

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
}

const IMAGE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
}

export function boundedRequest(request: Request, maxBytes: number): Request {
  if (!request.body) return request
  let read = 0
  const body = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        read += chunk.byteLength
        if (read > maxBytes) controller.error(new TypeError('request body exceeds its bound'))
        else controller.enqueue(chunk)
      },
    })
  )
  return new Request(request.url, { method: request.method, headers: request.headers, body, duplex: 'half' } as RequestInit)
}

export async function uploadFeedbackImage(session: AuthorizedSession, file: unknown): Promise<UploadedFeedbackImageView> {
  if (!(file instanceof File) || file.size === 0) throw new BadRequestError('The form needs an `image` file.')
  if (file.size > PRODUCT_FEEDBACK_IMAGE_BYTES_MAX) throw new PayloadTooLargeError(PRODUCT_FEEDBACK_IMAGE_BYTES_MAX)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const contentType = (await fileTypeFromBuffer(bytes))?.mime
  if (!isSupportImageType(contentType)) {
    throw new BadRequestError('An image must be a PNG, JPEG, GIF, WebP, AVIF or BMP file.')
  }
  const id = randomUUID()
  const bucket = await ensureTenantBucketChecked(bucketAdminS3Client, session.organizationId)
  const storageKey = `org/${session.organizationId}/product-feedback/${id}.${EXTENSIONS[contentType]}`
  await s3Client.send(
    new PutObjectCommand({ Bucket: bucket, Key: storageKey, Body: bytes, ContentLength: bytes.byteLength, ContentType: contentType })
  )
  await insertFeedbackImage({
    id,
    organizationId: session.organizationId,
    userId: session.userId,
    bucket,
    storageKey,
    contentType,
    bytes: bytes.byteLength,
  })
  return { id, src: feedbackImagePath(id) }
}

export async function assertOwnImages(
  session: AuthorizedSession,
  ids: readonly string[],
  reportId: string | null
): Promise<void> {
  const unique = [...new Set(ids)]
  const found = await countAttachableImages(session.organizationId, session.userId, unique, reportId)
  if (found !== unique.length) throw new BadRequestError('An image in this message is not one you uploaded.')
}

export async function attachOwnImages(session: AuthorizedSession, ids: readonly string[], reportId: string): Promise<void> {
  await attachImagesToReport(session.organizationId, session.userId, [...new Set(ids)], reportId)
}

async function readableImage(session: AuthorizedSession, id: string): Promise<ProductFeedbackImage | null> {
  const own = await getOrganizationFeedbackImage(session.organizationId, id)
  if (own?.userId === session.userId) return own
  if (own?.reportId && (await can(session, OFFICE_VIEW_PERMISSION))) return own
  if (!(await hasPlatformPermission(session, PLATFORM_PERMISSIONS.settingsView))) return null
  const any = await withPlatformAccess('product feedback: one image', () => getFeedbackImage(id))
  return any?.reportId ? any : null
}

export async function feedbackImageResponse(session: AuthorizedSession, id: string): Promise<Response> {
  if (!isFeedbackImageId(id)) throw new NotFoundError('Unknown image.')
  const image = await readableImage(session, id.toLowerCase())
  if (!image) throw new NotFoundError('Unknown image.')
  const object = await s3Client.send(new GetObjectCommand({ Bucket: image.bucket, Key: image.storageKey }))
  const bytes = await object.Body?.transformToByteArray()
  if (!bytes) throw new NotFoundError('Unknown image.')
  return new Response(bytes as BodyInit, {
    headers: {
      ...IMAGE_HEADERS,
      'Content-Type': image.contentType,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, max-age=86400, immutable',
    },
  })
}

export async function teamImageResponse(mediaId: string): Promise<Response> {
  if (!isFeedbackImageId(mediaId)) throw new NotFoundError('Unknown image.')
  const config = supportConfig()
  if (!config) throw new NotFoundError('Unknown image.')
  let image: Awaited<ReturnType<typeof readSupportImage>>
  try {
    image = await readSupportImage(config, mediaId.toLowerCase())
  } catch (error) {
    if (!(error instanceof PosthogSupportUnavailableError)) throw error
    throw new UpstreamError('The image could not be read.')
  }
  if (!image) throw new NotFoundError('Unknown image.')
  return new Response(image.bytes as BodyInit, {
    headers: {
      ...IMAGE_HEADERS,
      'Content-Type': image.contentType,
      'Content-Length': String(image.bytes.byteLength),
      'Cache-Control': 'private, max-age=86400, immutable',
    },
  })
}
