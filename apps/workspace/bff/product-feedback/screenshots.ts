import 'server-only'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { fileTypeFromBuffer } from 'file-type'
import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import {
  PRODUCT_FEEDBACK_SCREENSHOT_BYTES_MAX,
  PRODUCT_FEEDBACK_SCREENSHOT_TYPES,
  PRODUCT_FEEDBACK_SCREENSHOTS_MAX,
  type ProductFeedback,
  type ProductFeedbackScreenshot,
  type ProductFeedbackScreenshotType,
} from '@/lib/db/schema/product-feedback'
import { bucketAdminS3Client, s3Client } from '@/lib/s3'
import { ensureTenantBucketChecked } from '@/lib/storage/bucket'

export interface ScreenshotUpload {
  bytes: Uint8Array
  contentType: ProductFeedbackScreenshotType
}

const EXTENSIONS: Record<ProductFeedbackScreenshotType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

function isScreenshotType(mime: string | undefined): mime is ProductFeedbackScreenshotType {
  return (PRODUCT_FEEDBACK_SCREENSHOT_TYPES as readonly string[]).includes(mime ?? '')
}

export async function readScreenshotUploads(files: readonly File[]): Promise<ScreenshotUpload[]> {
  if (files.length > PRODUCT_FEEDBACK_SCREENSHOTS_MAX) {
    throw new BadRequestError(`At most ${PRODUCT_FEEDBACK_SCREENSHOTS_MAX} screenshots per report.`)
  }
  const uploads: ScreenshotUpload[] = []
  for (const file of files) {
    if (file.size === 0 || file.size > PRODUCT_FEEDBACK_SCREENSHOT_BYTES_MAX) {
      throw new BadRequestError(`A screenshot must be between 1 byte and ${PRODUCT_FEEDBACK_SCREENSHOT_BYTES_MAX} bytes.`)
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const sniffed = (await fileTypeFromBuffer(bytes))?.mime
    if (!isScreenshotType(sniffed)) {
      throw new BadRequestError('A screenshot must be a PNG, JPEG or WebP image.')
    }
    uploads.push({ bytes, contentType: sniffed })
  }
  return uploads
}

export function screenshotKey(organizationId: string, reportId: string, index: number, type: ProductFeedbackScreenshotType): string {
  return `org/${organizationId}/product-feedback/${reportId}/${index + 1}.${EXTENSIONS[type]}`
}

export async function storeScreenshots(
  organizationId: string,
  reportId: string,
  uploads: readonly ScreenshotUpload[]
): Promise<ProductFeedbackScreenshot[]> {
  if (uploads.length === 0) return []
  const bucket = await ensureTenantBucketChecked(bucketAdminS3Client, organizationId)
  return Promise.all(
    uploads.map(async (upload, index) => {
      const key = screenshotKey(organizationId, reportId, index, upload.contentType)
      await s3Client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: upload.bytes,
          ContentLength: upload.bytes.byteLength,
          ContentType: upload.contentType,
        })
      )
      return { bucket, key, contentType: upload.contentType, bytes: upload.bytes.byteLength }
    })
  )
}

export function parseScreenshotIndex(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? undefined : raw
  const index = value && /^[1-9]$/.test(value) ? Number(value) - 1 : -1
  if (index < 0) throw new NotFoundError('Unknown screenshot.')
  return index
}

export function screenshotPaths(base: string, row: Pick<ProductFeedback, 'screenshots'>): string[] {
  return (row.screenshots ?? []).map((_, index) => `${base}/screenshots/${index + 1}`)
}

export async function screenshotResponse(row: Pick<ProductFeedback, 'screenshots'>, index: number): Promise<Response> {
  const screenshot = row.screenshots?.[index]
  if (!screenshot) throw new NotFoundError('Unknown screenshot.')
  const object = await s3Client.send(new GetObjectCommand({ Bucket: screenshot.bucket, Key: screenshot.key }))
  const bytes = await object.Body?.transformToByteArray()
  if (!bytes) throw new NotFoundError('Unknown screenshot.')
  return new Response(bytes as BodyInit, {
    headers: {
      'Content-Type': screenshot.contentType,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, max-age=3600',
      'Content-Disposition': `inline; filename="screenshot-${index + 1}.${EXTENSIONS[screenshot.contentType]}"`,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
}
