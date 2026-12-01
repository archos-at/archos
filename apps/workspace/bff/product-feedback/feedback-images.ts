import 'server-only'
import type { Nodes, Root } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { BadRequestError } from '@/lib/api/errors'
import { supportImageUrl, type TipTapNode } from '@/lib/posthog-support/media'
import type { PosthogSupportConfig } from '@/lib/posthog-support/types'
import { PRODUCT_FEEDBACK_IMAGES_MAX } from './types'

export const FEEDBACK_IMAGE_PATH = '/api/feedback/images/'

const GUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const OWN_IMAGE = new RegExp(`^${FEEDBACK_IMAGE_PATH}(${GUID})$`, 'i')

const parser = unified().use(remarkParse).use(remarkGfm)

export function feedbackImagePath(mediaId: string): string {
  return `${FEEDBACK_IMAGE_PATH}${mediaId}`
}

export function isFeedbackImageId(value: string): boolean {
  return new RegExp(`^${GUID}$`, 'i').test(value)
}

function parse(markdown: string): Root {
  return parser.parse(markdown)
}

function refuse(reason: string): never {
  throw new BadRequestError(reason)
}

function ownImageIds(tree: Root): string[] {
  const ids: string[] = []
  const visit = (node: Nodes): void => {
    if (node.type === 'image') {
      const own = OWN_IMAGE.exec(node.url)
      if (!own?.[1]) refuse('An image in feedback must be one uploaded through /api/feedback/images.')
      ids.push(own[1].toLowerCase())
    }
    if (node.type === 'imageReference') refuse('Feedback takes images inline, not as references.')
    if (node.type === 'html' && /<img\b/i.test(node.value)) refuse('Feedback takes no HTML images.')
    if ('children' in node) node.children.forEach(visit)
  }
  visit(tree)
  if (ids.length > PRODUCT_FEEDBACK_IMAGES_MAX) refuse(`At most ${PRODUCT_FEEDBACK_IMAGES_MAX} images per message.`)
  return ids
}

function plain(node: Nodes, image: () => string): string {
  const inline = (children: Nodes[]): string => children.map((child) => plain(child, image)).join('')
  const blocks = (children: Nodes[], gap: string): string =>
    children
      .map((child) => plain(child, image))
      .filter((text) => text.trim() !== '')
      .join(gap)
  switch (node.type) {
    case 'root':
    case 'blockquote':
      return blocks(node.children, '\n\n')
    case 'listItem':
      return blocks(node.children, '\n')
    case 'list':
      return node.children
        .map((item, index) => `${node.ordered ? `${(node.start ?? 1) + index}.` : '-'} ${plain(item, image)}`)
        .join('\n')
    case 'table':
      return node.children.map((row) => row.children.map((cell) => inline(cell.children)).join(' | ')).join('\n')
    case 'link': {
      const text = inline(node.children)
      return text && text !== node.url ? `${text} (${node.url})` : node.url
    }
    case 'image':
    case 'imageReference':
      return image()
    case 'text':
    case 'inlineCode':
    case 'code':
    case 'html':
      return node.value.replace(/ /g, ' ')
    case 'break':
      return '\n'
    case 'thematicBreak':
      return '---'
    case 'definition':
    case 'footnoteDefinition':
      return ''
    default:
      return 'children' in node ? inline(node.children) : ''
  }
}

export interface ReadFeedbackMessage {
  imageIds: string[]
  plainText: string
}

export function readFeedbackMarkdown(markdown: string): ReadFeedbackMessage {
  const tree = parse(markdown)
  const imageIds = ownImageIds(tree)
  let count = 0
  return { imageIds, plainText: plain(tree, () => `[Bild ${++count}]`).trim() }
}

const IMAGE_SLOT = '\uE000'

export async function maskedTicketText(
  markdown: string,
  config: Pick<PosthogSupportConfig, 'appHost'>,
  mask: (text: string) => Promise<string>
): Promise<ReadFeedbackMessage> {
  const tree = parse(markdown)
  const imageIds = ownImageIds(tree)
  const pieces = plain(tree, () => IMAGE_SLOT).trim().split(IMAGE_SLOT)
  const masked = await Promise.all(pieces.map((piece) => (piece.trim() ? mask(piece) : piece)))
  const plainText = masked
    .map((piece, index) =>
      index < imageIds.length ? `${piece}![Bild ${index + 1}](${supportImageUrl(config, imageIds[index] ?? '')})` : piece
    )
    .join('')
  return { imageIds, plainText }
}

export function plainExcerptText(markdown: string): string {
  return plain(parse(markdown), () => '🖼').trim()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function fromPosthogMarkdown(markdown: string, config: Pick<PosthogSupportConfig, 'appHost'> | null): string {
  if (!config) return markdown
  const posthogImage = new RegExp(`${escapeRegExp(config.appHost)}/uploaded_media/(${GUID})`, 'gi')
  return markdown.replace(posthogImage, (_, id: string) => feedbackImagePath(id.toLowerCase()))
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
