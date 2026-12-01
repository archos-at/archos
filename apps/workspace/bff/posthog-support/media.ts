import 'server-only'
import { z } from 'zod'
import { jsonOf, parseOrThrow, privateHeaders, send, ticketUrl } from './client'
import { PosthogSupportUnavailableError, type PosthogSupportConfig } from './types'

export const SUPPORT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp'] as const
export type SupportImageType = (typeof SUPPORT_IMAGE_TYPES)[number]

export const SUPPORT_IMAGE_BYTES_MAX = 4 * 1024 * 1024

export function isSupportImageType(mime: string | null | undefined): mime is SupportImageType {
  return (SUPPORT_IMAGE_TYPES as readonly string[]).includes(mime ?? '')
}

export function supportImageUrl(config: Pick<PosthogSupportConfig, 'appHost'>, mediaId: string): string {
  return `${config.appHost}/uploaded_media/${mediaId}`
}

const uploadedSchema = z.object({ id: z.guid() }).passthrough()

export async function uploadSupportImage(
  config: PosthogSupportConfig,
  image: { bytes: Uint8Array; contentType: SupportImageType; filename: string },
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const what = 'upload image'
  const form = new FormData()
  form.set('image', new Blob([image.bytes as BlobPart], { type: image.contentType }), image.filename)
  const response = await send(fetchImpl, what, `${config.appHost}/api/projects/${config.projectId}/uploaded_media/`, {
    method: 'POST',
    headers: privateHeaders(config),
    body: form,
  })
  return parseOrThrow(uploadedSchema, await jsonOf(response, what), what).id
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

export interface TipTapNode {
  type: string
  attrs?: Record<string, unknown>
  content?: TipTapNode[]
  text?: string
}

export async function addInternalNote(
  config: PosthogSupportConfig,
  ticketId: string,
  note: { message: string; richContent: { type: 'doc'; content: TipTapNode[] } },
  fetchImpl: typeof fetch = fetch
): Promise<void> {
  const what = 'internal note'
  const response = await send(fetchImpl, what, `${ticketUrl(config, ticketId)}reply/`, {
    method: 'POST',
    headers: { ...privateHeaders(config), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: note.message, is_private: true, rich_content: note.richContent }),
  })
  await jsonOf(response, what)
}
