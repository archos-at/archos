import type { Nodes, Root, RootContent } from 'mdast'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import { unified } from 'unified'
import type { TextDirective } from 'mdast-util-directive'
import { PERSON_DIRECTIVE } from '@/lib/text/page-directives'

const reader = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkDirective)

export const parseMarkdown = (markdown: string): Root => reader.parse(markdown)

const writerWith = (bullet: '-' | '*', bulletOrdered: '.' | ')') =>
  unified()
    .use(remarkStringify, { bullet, bulletOrdered, bulletOther: bullet === '-' ? '*' : '-', emphasis: '*', strong: '*', fences: true, rule: '-', listItemIndent: 'one', resourceLink: false })
    .use(remarkGfm, { tablePipeAlign: false })
    .use(remarkMath)
    .use(remarkDirective)

const WRITERS = { first: writerWith('-', '.'), second: writerWith('*', ')') }

export function writeMarkdown(block: RootContent, listMarker: 'first' | 'second' = 'first'): string {
  return WRITERS[listMarker].stringify({ type: 'root', children: [block] }).replace(/\n+$/, '')
}

const attributesWritten = (attributes: TextDirective['attributes']): string => {
  const pairs = Object.entries(attributes ?? {}).map(([name, value]) => `${name}="${value ?? ''}"`)
  return pairs.length > 0 ? `{${pairs.join(' ')}}` : ''
}

const isPersonNamed = (node: TextDirective): boolean => node.name === PERSON_DIRECTIVE && Boolean(node.attributes?.user)

export function plainTextOf(node: Nodes): string {
  if ('value' in node) return node.value
  const text = 'children' in node ? node.children.map(plainTextOf).join('') : ''
  if (node.type !== 'textDirective' || isPersonNamed(node)) return text
  return `:${node.name}${text ? `[${text}]` : ''}${attributesWritten(node.attributes)}`
}
