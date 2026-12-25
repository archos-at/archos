import type { Image, Link, PhrasingContent } from 'mdast'
import { plainTextOf } from '../../pages/lib/page-syntax'
import type { LinkIn } from './value-words'
import type { PageTarget, TargetOf } from './page-target'

export interface PageReading {
  readonly source: string
  readonly targetOf: TargetOf
}

type Positioned = { position?: { start: { offset?: number }; end: { offset?: number } } | undefined }

export const writtenAs = ({ position }: Positioned, { source }: PageReading): string => source.slice(position?.start.offset ?? 0, position?.end.offset ?? 0)

export const text = (value: string): PhrasingContent[] => (value === '' ? [] : [{ type: 'text', value }])

export const lines = (value: string): PhrasingContent[] =>
  value.split('\n').flatMap((line, at): PhrasingContent[] => (at === 0 ? text(line) : [{ type: 'break' }, ...text(line.trimStart())]))

const link = (url: string, label: string): PhrasingContent[] => [{ type: 'link', url, children: text(label) }]

export function linkOf(target: PageTarget, label: string): PhrasingContent[] {
  switch (target.kind) {
    case 'page':
      return link(target.href, label || target.title)
    case 'file':
    case 'picture':
      return link(target.href, label || target.name)
    case 'web':
      return link(target.url, label || target.url)
    case 'words':
      return text(label || target.name)
  }
}

export const linkIn = (targetOf: TargetOf): LinkIn => (destination, label) => {
  const target = targetOf(destination, true)
  return target.kind === 'words' ? null : linkOf(target, label.trim())
}

function linked(node: Link, reading: PageReading): PhrasingContent[] {
  const target = reading.targetOf(node.url)
  const label = plainTextOf(node).trim()
  const isPlain = label === '' || node.children.every((child) => child.type === 'text')
  if (isPlain || (target.kind !== 'web' && target.kind !== 'words')) return linkOf(target, label)
  const children = words(node.children, reading)
  return target.kind === 'web' ? [{ type: 'link', url: target.url, children: children as Link['children'] }] : children
}

const pictureWords = (node: Image, { targetOf }: PageReading): PhrasingContent[] => linkOf(targetOf(node.url), node.alt?.trim() ?? '')

const PRICE_AFTER = /^\d/

function formula(value: string, written: string, next: PhrasingContent | undefined): boolean {
  const inside = written.replace(/^\$+|\$+$/g, '')
  return value.trim() !== '' && inside === inside.trim() && !(next?.type === 'text' && PRICE_AFTER.test(next.value))
}

export function word(node: PhrasingContent, next: PhrasingContent | undefined, reading: PageReading): PhrasingContent[] {
  switch (node.type) {
    case 'text':
      return lines(node.value)
    case 'link':
      return linked(node, reading)
    case 'image':
      return pictureWords(node, reading)
    case 'strong':
    case 'emphasis':
    case 'delete': {
      const children = words(node.children, reading)
      return children.length > 0 ? [{ ...node, children }] : []
    }
    case 'html':
      return /^<br\s*\/?>$/i.test(node.value) ? [{ type: 'break' }] : lines(node.value)
    case 'inlineMath': {
      const written = writtenAs(node, reading)
      return formula(node.value, written, next) ? [node] : text(written)
    }
    case 'break':
    case 'inlineCode':
      return [node]
    default:
      return lines(writtenAs(node, reading))
  }
}

export const words = (nodes: readonly PhrasingContent[], reading: PageReading): PhrasingContent[] => nodes.flatMap((node, at) => word(node, nodes[at + 1], reading))

export const isBlank = (node: PhrasingContent | undefined): boolean => node?.type === 'break' || (node?.type === 'text' && node.value.trim() === '')

export function withoutEdges(nodes: readonly PhrasingContent[]): PhrasingContent[] {
  let start = 0
  let end = nodes.length
  while (start < end && isBlank(nodes[start])) start += 1
  while (end > start && isBlank(nodes[end - 1])) end -= 1
  return nodes.slice(start, end).map((node, at, kept) => {
    if (node.type !== 'text') return node
    const from = at === 0 ? node.value.trimStart() : node.value
    return { ...node, value: at === kept.length - 1 ? from.trimEnd() : from }
  })
}

export const inOneCell = (nodes: readonly PhrasingContent[]): PhrasingContent[] => withoutEdges(nodes).map((node) => (node.type === 'break' ? { type: 'html', value: '<br>' } : node))

export const oneLine = (nodes: readonly PhrasingContent[]): PhrasingContent[] =>
  withoutEdges(nodes).map((node) => (node.type === 'break' ? { type: 'text', value: ' ' } : node))
