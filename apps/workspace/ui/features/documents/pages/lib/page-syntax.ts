import type { AlignType, Nodes, Root, RootContent, Table } from 'mdast'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import remarkStringify, { type Options } from 'remark-stringify'
import { unified } from 'unified'
import { visit } from 'unist-util-visit'
import type { TextDirective } from 'mdast-util-directive'
import { PERSON_DIRECTIVE } from '@/lib/text/page-directives'

const reader = unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkDirective)

const BOX = /^\[([ xX])\]$/

/** GFM reads a box without words behind it as the characters it is written with; on a page it is a task still to be named. */
export function parseMarkdown(markdown: string): Root {
  const tree = reader.parse(markdown)
  visit(tree, 'listItem', (item) => {
    const [first, ...rest] = item.children
    const box = first?.type === 'paragraph' ? BOX.exec(markdown.slice(first.position?.start.offset, first.position?.end.offset).trim()) : null
    if (!box) return
    item.checked = box[1] !== ' '
    item.children = rest
  })
  return tree
}

const delimiter = (align: AlignType | undefined, length = 1): string => {
  const before = align === 'left' || align === 'center' ? ':' : ''
  const after = align === 'right' || align === 'center' ? ':' : ''
  return `${before}${'-'.repeat(Math.max(1, length - before.length - after.length))}${after}`
}

const writeTable: NonNullable<NonNullable<Options['handlers']>['table']> = (node: Table, _parent, state, info) => {
  const columns = Array.from({ length: Math.max(...node.children.map(({ children }) => children.length)) }, (_, column) => column)
  const leave = state.enter('table')
  const [head, ...rows] = node.children.map((row) =>
    state.handle({ ...row, children: columns.map((column) => row.children[column] ?? { type: 'tableCell', children: [] }) }, node, state, info)
  )
  leave()
  const delimiters = columns.map((column) => delimiter(node.align?.[column], node.data?.widths?.[column]))
  return [head, `| ${delimiters.join(' | ')} |`, ...rows].join('\n')
}

const writerWith = (bullet: '-' | '*', bulletOrdered: '.' | ')') =>
  unified()
    .use(remarkStringify, { bullet, bulletOrdered, bulletOther: bullet === '-' ? '*' : '-', emphasis: '*', strong: '*', fences: true, rule: '-', listItemIndent: 'one', resourceLink: false, handlers: { table: writeTable } })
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
