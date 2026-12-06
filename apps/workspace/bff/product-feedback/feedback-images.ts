import 'server-only'
import type { Nodes, Root } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { BadRequestError } from '@/lib/api/errors'
import type { PosthogSupportConfig } from '@/lib/posthog-support/types'
import { PRODUCT_FEEDBACK_IMAGES_MAX } from './types'

export const FEEDBACK_IMAGE_PATH = '/api/feedback/images/'
export const TEAM_IMAGE_PATH = '/api/feedback/team-images/'

const GUID_ONLY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const OWN_IMAGE = /^\/api\/feedback\/images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
const IMAGE_LINK =
  /(?<!!)\[([^\]]*)\]\((https?:\/\/[^/\s()]+)\/api\/feedback\/images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)/gi
const POSTHOG_MEDIA = /(https?:\/\/[^/\s()]+)\/uploaded_media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi

const parser = unified().use(remarkParse).use(remarkGfm)

export function feedbackImagePath(mediaId: string): string {
  return `${FEEDBACK_IMAGE_PATH}${mediaId}`
}

export function isFeedbackImageId(value: string): boolean {
  return GUID_ONLY.test(value)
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

function plain(node: Nodes, image: (node: Nodes) => string): string {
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
      return image(node)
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

const IMAGE_SLOT = '\u0000'

function imageLink(index: number, id: string, appOrigin: string | null): string {
  return appOrigin ? `[Bild ${index + 1}](${appOrigin}${feedbackImagePath(id)})` : `[Bild ${index + 1}]`
}

export async function maskedTicketText(
  markdown: string,
  config: Pick<PosthogSupportConfig, 'appOrigin'>,
  mask: (text: string) => Promise<string>
): Promise<ReadFeedbackMessage> {
  const tree = parse(markdown)
  const imageIds = ownImageIds(tree)
  const shown: string[] = []
  const pieces = plain(tree, (node) => {
    const own = node.type === 'image' ? OWN_IMAGE.exec(node.url)?.[1] : undefined
    if (own) shown.push(own.toLowerCase())
    return own ? IMAGE_SLOT : ''
  })
    .trim()
    .split(IMAGE_SLOT)
  const masked = await Promise.all(pieces.map((piece) => (piece.trim() ? mask(piece) : Promise.resolve(piece))))
  const plainText = masked
    .map((piece, index) => (index < shown.length ? `${piece}${imageLink(index, shown[index] ?? '', config.appOrigin)}` : piece))
    .join('')
  return { imageIds, plainText }
}

export function plainExcerptText(markdown: string): string {
  return plain(parse(markdown), () => '').trim()
}

export function fromPosthogMarkdown(
  markdown: string,
  config: Pick<PosthogSupportConfig, 'appHost' | 'appOrigin'> | null
): string {
  if (!config) return markdown
  return markdown
    .replace(IMAGE_LINK, (link: string, alt: string, origin: string, id: string) =>
      origin === config.appOrigin ? `![${alt}](${feedbackImagePath(id.toLowerCase())})` : link
    )
    .replace(POSTHOG_MEDIA, (url: string, origin: string, id: string) =>
      origin === config.appHost ? `${TEAM_IMAGE_PATH}${id.toLowerCase()}` : url
    )
}
