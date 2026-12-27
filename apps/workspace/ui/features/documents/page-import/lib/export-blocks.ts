import type { BlockContent, DefinitionContent, Paragraph, PhrasingContent, Root, RootContent, Table } from 'mdast'
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive'
import { CALLOUT_DIRECTIVE, FILE_CARD_DIRECTIVE, PAGE_CARD_DIRECTIVE, TOGGLE_DIRECTIVE } from '@/lib/text/page-directives'
import { parseMarkdown, writeMarkdown } from '../../pages/lib/page-syntax'
import { cleanSource } from './export-source'
import { SUMMARY_MARK, withDirectives } from './nested-blocks'
import { listBlocks, toggle } from './page-lists'
import type { PageTarget, TargetOf } from './page-target'
import { inOneCell, isBlank, linkOf, lines, oneLine, withoutEdges, word, words, writtenAs, type PageReading } from './page-words'

type Block = RootContent | BlockContent | DefinitionContent

const paragraphOf = (children: readonly PhrasingContent[]): RootContent[] => {
  const kept = withoutEdges(children)
  return kept.length > 0 ? [{ type: 'paragraph', children: kept }] : []
}

const card = (name: string, href: string, label: string): LeafDirective => ({ type: 'leafDirective', name, attributes: { href }, children: [{ type: 'text', value: label }] })

export const fileCard = (href: string, name: string): RootContent => card(FILE_CARD_DIRECTIVE, href, name)

const NAMELESS_CAPTION = /^(?:untitled|image|unbenannt)?(?:[ _-]?\d+)?$/i

function captionOf(alt: string, name: string): string | null {
  const caption = alt.trim()
  const stem = name.replace(/\.[^.]+$/, '')
  return caption === name || caption === stem || NAMELESS_CAPTION.test(caption.replace(/\.[^.]+$/, '')) ? null : caption
}

function standing(target: PageTarget, label: string, isImage: boolean): RootContent[] | null {
  if (target.kind === 'page') return [card(PAGE_CARD_DIRECTIVE, target.href, target.title)]
  if (target.kind === 'picture' && isImage) return [{ type: 'paragraph', children: [{ type: 'image', url: target.src, alt: captionOf(label, target.name) }] }]
  if (target.kind === 'file' || target.kind === 'picture') return [card(FILE_CARD_DIRECTIVE, target.href, target.name)]
  return isImage ? paragraphOf(linkOf(target, label)) : null
}

const pictureIn = (node: PhrasingContent): PhrasingContent => {
  const only = node.type === 'link' && node.children.length === 1 ? node.children[0] : undefined
  return only?.type === 'image' ? only : node
}

function standingBlock(node: PhrasingContent, linksStand: boolean, { targetOf }: PageReading): RootContent[] | null {
  const child = pictureIn(node)
  if (child.type === 'image') return standing(targetOf(child.url), child.alt ?? '', true)
  return child.type === 'link' && linksStand ? standing(targetOf(child.url), '', false) : null
}

function paragraphBlocks(node: Paragraph, reading: PageReading): RootContent[] {
  const linksStand = node.children.every((child) => isBlank(child) || child.type === 'link' || child.type === 'image')
  const blocks: RootContent[] = []
  let line: PhrasingContent[] = []
  node.children.forEach((child, at) => {
    const block = standingBlock(child, linksStand, reading)
    if (!block) {
      line.push(...word(child, node.children[at + 1], reading))
      return
    }
    blocks.push(...paragraphOf(line), ...block)
    line = []
  })
  return [...blocks, ...paragraphOf(line)]
}

const withoutMark = (nodes: readonly PhrasingContent[]): PhrasingContent[] =>
  nodes.map((node, at) => (at === 0 && node.type === 'text' ? { ...node, value: node.value.replace(SUMMARY_MARK, '') } : node))

const SHOWN_AS_CODE: Readonly<Record<string, string>> = { html: 'markup' }

function tableOf(node: Table, reading: PageReading): Table {
  return { ...node, children: node.children.map((row) => ({ ...row, children: row.children.map((cell) => ({ ...cell, children: inOneCell(words(cell.children, reading)) })) })) }
}

function directiveBlocks(node: ContainerDirective, reading: PageReading): RootContent[] {
  const [first, ...rest] = node.children
  if (node.name === TOGGLE_DIRECTIVE && first?.type === 'paragraph') {
    return [toggle(oneLine(withoutMark(words(first.children, reading))), blocksOf(rest, reading))]
  }
  if (node.name === CALLOUT_DIRECTIVE) return [{ ...node, children: blocksOf(node.children, reading) as ContainerDirective['children'] }]
  return paragraphOf(lines(writtenAs(node, reading)))
}

function blockOf(node: Block, reading: PageReading): RootContent[] {
  switch (node.type) {
    case 'paragraph':
      return paragraphBlocks(node, reading)
    case 'heading': {
      const children = oneLine(words(node.children, reading))
      return children.length > 0 ? [{ ...node, children }] : []
    }
    case 'blockquote':
      return [{ ...node, children: blocksOf(node.children, reading) as BlockContent[] }]
    case 'list':
      return listBlocks(node, (children) => blocksOf(children, reading))
    case 'table':
      return [tableOf(node, reading)]
    case 'containerDirective':
      return directiveBlocks(node, reading)
    case 'code':
      return [{ ...node, lang: SHOWN_AS_CODE[node.lang?.toLowerCase() ?? ''] ?? node.lang }]
    case 'math':
    case 'thematicBreak':
      return [node]
    default:
      return paragraphOf(lines(writtenAs(node, reading)))
  }
}

const blocksOf = (nodes: readonly Block[], reading: PageReading): RootContent[] => nodes.flatMap((node) => blockOf(node, reading))

export function writeBlocks(blocks: Root['children']): string {
  let marker: 'first' | 'second' = 'first'
  const written = blocks.map((block, at) => {
    const previous = blocks[at - 1]
    const joins = block.type === 'list' && previous?.type === 'list' && Boolean(block.ordered) === Boolean(previous.ordered)
    marker = joins && marker === 'first' ? 'second' : 'first'
    return writeMarkdown(block, marker)
  })
  return written.length > 0 ? `${written.join('\n\n')}\n` : ''
}

export function blocksOfExport(source: string, targetOf: TargetOf, holds: (destination: string) => boolean): RootContent[] {
  const cleaned = withDirectives(cleanSource(source, holds))
  return blocksOf(parseMarkdown(cleaned).children, { source: cleaned, targetOf })
}
