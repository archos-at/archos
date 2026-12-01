import 'server-only'
import { BadRequestError } from '@/lib/api/errors'
import { supportImageUrl, type TipTapNode } from '@/lib/posthog-support/media'
import type { PosthogSupportConfig } from '@/lib/posthog-support/types'
import { PRODUCT_FEEDBACK_IMAGES_MAX } from './types'

export const FEEDBACK_IMAGE_PATH = '/api/feedback/images/'

const GUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const IMAGE_TOKEN = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
const OWN_IMAGE = new RegExp(`^${FEEDBACK_IMAGE_PATH}(${GUID})$`, 'i')

export function feedbackImagePath(mediaId: string): string {
  return `${FEEDBACK_IMAGE_PATH}${mediaId}`
}

export function isFeedbackImageId(value: string): boolean {
  return new RegExp(`^${GUID}$`, 'i').test(value)
}

export function feedbackImageIds(markdown: string): string[] {
  const ids: string[] = []
  for (const [, , src] of markdown.matchAll(IMAGE_TOKEN)) {
    const own = OWN_IMAGE.exec(src ?? '')
    if (!own?.[1]) throw new BadRequestError('An image in feedback must be one uploaded through /api/feedback/images.')
    ids.push(own[1].toLowerCase())
  }
  if (ids.length > PRODUCT_FEEDBACK_IMAGES_MAX) {
    throw new BadRequestError(`At most ${PRODUCT_FEEDBACK_IMAGES_MAX} images per message.`)
  }
  return ids
}

export async function maskAroundImages(markdown: string, mask: (text: string) => Promise<string>): Promise<string> {
  const parts: Array<string | Promise<string>> = []
  let last = 0
  for (const match of markdown.matchAll(IMAGE_TOKEN)) {
    const at = match.index ?? 0
    const text = markdown.slice(last, at)
    parts.push(text.trim() ? mask(text) : text, match[0])
    last = at + match[0].length
  }
  const tail = markdown.slice(last)
  parts.push(tail.trim() ? mask(tail) : tail)
  return (await Promise.all(parts)).join('')
}

export function toPosthogMarkdown(markdown: string, config: Pick<PosthogSupportConfig, 'appHost'>): string {
  return markdown.replace(new RegExp(`${FEEDBACK_IMAGE_PATH}(${GUID})`, 'gi'), (_, id: string) =>
    supportImageUrl(config, id.toLowerCase())
  )
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function fromPosthogMarkdown(markdown: string, config: Pick<PosthogSupportConfig, 'appHost'> | null): string {
  if (!config) return markdown
  const posthogImage = new RegExp(`${escapeRegExp(config.appHost)}/uploaded_media/(${GUID})`, 'gi')
  return markdown.replace(posthogImage, (_, id: string) => feedbackImagePath(id.toLowerCase()))
}

export function withoutImages(markdown: string, placeholder: string): string {
  return markdown.replace(IMAGE_TOKEN, (_, alt: string) => (alt.trim() ? `[${alt.trim()}]` : placeholder))
}

export function imageNote(
  ids: readonly string[],
  config: Pick<PosthogSupportConfig, 'appHost'>,
  lead: string
): { message: string; richContent: { type: 'doc'; content: TipTapNode[] } } {
  const urls = ids.map((id) => supportImageUrl(config, id))
  return {
    message: [lead, ...urls.map((url, index) => `![Bild ${index + 1}](${url})`)].join('\n\n'),
    richContent: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: lead }] },
        ...urls.map((src, index) => ({ type: 'image', attrs: { src, alt: `Bild ${index + 1}` } })),
      ],
    },
  }
}

export function plainExcerptText(markdown: string): string {
  return withoutImages(markdown, '[Bild]')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+\.\s+)/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
}
