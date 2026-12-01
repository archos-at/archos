import 'server-only'
import { send } from './client'
import { PosthogSupportUnavailableError, type PosthogSupportConfig } from './types'

export const SUPPORT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp'] as const
export type SupportImageType = (typeof SUPPORT_IMAGE_TYPES)[number]

export function isSupportImageType(mime: string | null | undefined): mime is SupportImageType {
  return (SUPPORT_IMAGE_TYPES as readonly string[]).includes(mime ?? '')
}

export function supportImageUrl(config: Pick<PosthogSupportConfig, 'appHost'>, mediaId: string): string {
  return `${config.appHost}/uploaded_media/${mediaId}`
}

export async function readSupportImage(
  config: PosthogSupportConfig,
  mediaId: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ bytes: Uint8Array; contentType: SupportImageType } | null> {
  const what = 'read image'
  const response = await send(fetchImpl, what, supportImageUrl(config, mediaId), { headers: { Accept: 'image/*' } })
  if (response.status === 404) return null
  if (!response.ok) throw new PosthogSupportUnavailableError(`PostHog Support ${what}: HTTP ${response.status}`, response.status)
  const contentType = response.headers.get('content-type')?.split(';')[0]?.trim()
  if (!isSupportImageType(contentType)) return null
  return { bytes: new Uint8Array(await response.arrayBuffer()), contentType }
}
