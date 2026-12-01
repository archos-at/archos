import 'server-only'
import { fileTypeFromBuffer } from 'file-type'
import { BadRequestError, NotFoundError, PayloadTooLargeError, ServiceUnavailableError, UpstreamError } from '@/lib/api/errors'
import {
  isSupportImageType,
  readSupportImage,
  SUPPORT_IMAGE_BYTES_MAX,
  uploadSupportImage,
} from '@/lib/posthog-support/media'
import { PosthogSupportUnavailableError } from '@/lib/posthog-support/types'
import { feedbackImagePath, isFeedbackImageId } from './feedback-images'
import { supportConfig } from './support-config'
import type { UploadedFeedbackImageView } from './types'

function configOrUnavailable() {
  const config = supportConfig()
  if (!config) throw new ServiceUnavailableError('Images cannot be attached to feedback here.')
  return config
}

export async function uploadFeedbackImage(file: unknown): Promise<UploadedFeedbackImageView> {
  if (!(file instanceof File) || file.size === 0) throw new BadRequestError('The form needs an `image` file.')
  if (file.size > SUPPORT_IMAGE_BYTES_MAX) throw new PayloadTooLargeError(SUPPORT_IMAGE_BYTES_MAX)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const contentType = (await fileTypeFromBuffer(bytes))?.mime
  if (!isSupportImageType(contentType)) {
    throw new BadRequestError('An image must be a PNG, JPEG, GIF, WebP, AVIF or BMP file.')
  }
  const config = configOrUnavailable()
  try {
    const id = await uploadSupportImage(config, { bytes, contentType, filename: `image.${contentType.split('/')[1]}` })
    return { id, src: feedbackImagePath(id) }
  } catch (error) {
    if (!(error instanceof PosthogSupportUnavailableError)) throw error
    console.error('[product-feedback] image not uploaded to PostHog:', error.message)
    throw new UpstreamError('The image could not be uploaded.')
  }
}

export async function feedbackImageResponse(mediaId: string): Promise<Response> {
  if (!isFeedbackImageId(mediaId)) throw new NotFoundError('Unknown image.')
  const config = configOrUnavailable()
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
      'Content-Type': image.contentType,
      'Content-Length': String(image.bytes.byteLength),
      'Cache-Control': 'private, max-age=86400, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
}
