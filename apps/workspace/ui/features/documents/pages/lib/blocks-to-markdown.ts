import type { JSONContent } from '@tiptap/core'
import type { AlignType, BlockContent, Paragraph, PhrasingContent, RootContent, TableRow } from 'mdast'
import type { ContainerDirective, LeafDirective } from 'mdast-util-directive'
import { CALLOUT_DIRECTIVE, COLUMN_DIRECTIVE, COLUMNS_DIRECTIVE, CONTENTS_DIRECTIVE, FILE_CARD_DIRECTIVE, OPEN_POINTS_DIRECTIVE, PAGE_CARD_DIRECTIVE, PERSON_DIRECTIVE, TOGGLE_DIRECTIVE } from '@/lib/text/page-directives'
import { EMPTY_LINE } from './markdown-to-blocks'
import { CITATION, apartFromCitation, citationOfElement, writtenCitation } from './page-citations'
import { sharesOf } from './table-widths'

const childrenOf = (node: JSONContent): JSONContent[] => node.content ?? []
const attr = (node: JSONContent, name: string): string => String(node.attrs?.[name] ?? '')

const MARK_ORDER = ['link', 'bold', 'italic', 'strike'] as const
type OuterMark = (typeof MARK_ORDER)[number]

const markKey = (node: JSONContent, type: OuterMark): string | null => {
  const mark = node.marks?.find((one) => one.type === type)
  return mark ? JSON.stringify(mark.attrs ?? {}) : null
}

function literal(node: JSONContent): PhrasingContent[] {
  switch (node.type) {
    case 'text': {
      const value = node.text ?? ''
      return [node.marks?.some(({ type }) => type === 'code') ? { type: 'inlineCode', value } : { type: 'text', value }]
    }
    case 'hardBreak':
      return [{ type: 'break' }]
    case 'inlineMath':
      return [{ type: 'inlineMath', value: attr(node, 'value') }]
    case 'documentLink':
      return [{ type: 'link', url: attr(node, 'href'), children: [{ type: 'text', value: attr(node, 'label') }] }]
    case 'person':
      return [{ type: 'textDirective', name: PERSON_DIRECTIVE, attributes: { user: attr(node, 'user') }, children: [{ type: 'text', value: attr(node, 'label') }] }]
    case CITATION: {
      const citation = citationOfElement({ attrs: node.attrs ?? {} })
      return citation ? [{ type: 'html', value: writtenCitation(citation) }] : [{ type: 'text', value: attr(node, 'label') }]
    }
    case 'rawInline':
      return [{ type: 'html', value: attr(node, 'value') }]
    default:
      return []
  }
}

const beforeCitation = (nodes: PhrasingContent[]): PhrasingContent[] =>
  nodes.flatMap((node): PhrasingContent[] => {
    if (node.type !== 'text') return [node]
    const { text, written } = apartFromCitation(node.value)
    return written ? [{ type: 'text', value: text }, { type: 'html', value: written }] : [node]
  })

function runLength(nodes: readonly JSONContent[], type: OuterMark): number {
  const key = nodes[0] ? markKey(nodes[0], type) : null
  if (key === null) return 0
  const end = nodes.findIndex((node) => markKey(node, type) !== key)
  return end === -1 ? nodes.length : end
}

const without = (node: JSONContent, type: OuterMark): JSONContent => ({ ...node, marks: node.marks?.filter((mark) => mark.type !== type) })

function wrapped(type: OuterMark, nodes: readonly JSONContent[]): PhrasingContent {
  const children = phrasing(nodes.map((node) => without(node, type)))
  if (type === 'bold') return { type: 'strong', children }
  if (type === 'italic') return { type: 'emphasis', children }
  if (type === 'strike') return { type: 'delete', children }
  const attrs = nodes[0]?.marks?.find((mark) => mark.type === 'link')?.attrs
  return { type: 'link', url: String(attrs?.href ?? ''), title: attrs?.title ? String(attrs.title) : null, children } as PhrasingContent
}

const isBlank = (node: JSONContent): boolean => node.type === 'text' && (node.text ?? '').trim() === ''

function spacesOutside(nodes: readonly JSONContent[], type: OuterMark): { before: JSONContent[]; inside: JSONContent[]; after: JSONContent[] } {
  if (type === 'link') return { before: [], inside: [...nodes], after: [] }
  const inside = [...nodes]
  const before: JSONContent[] = []
  const after: JSONContent[] = []
  while (inside[0] && isBlank(inside[0])) before.push(without(inside.shift() as JSONContent, type))
  while (inside.length > 0 && isBlank(inside[inside.length - 1] as JSONContent)) after.unshift(without(inside.pop() as JSONContent, type))
  const isCode = (node: JSONContent | undefined) => node?.marks?.some((mark) => mark.type === 'code')
  const first = inside[0]
  if (first?.type === 'text' && !isCode(first)) {
    const lead = /^\s+/.exec(first.text ?? '')?.[0]
    if (lead) {
      before.push(without({ ...first, text: lead }, type))
      inside[0] = { ...first, text: first.text?.slice(lead.length) }
    }
  }
  const last = inside[inside.length - 1]
  if (last?.type === 'text' && !isCode(last)) {
    const trail = /\s+$/.exec(last.text ?? '')?.[0]
    if (trail) {
      after.unshift(without({ ...last, text: trail }, type))
      inside[inside.length - 1] = { ...last, text: last.text?.slice(0, -trail.length) }
    }
  }
  return { before, inside, after }
}

function phrasing(nodes: readonly JSONContent[]): PhrasingContent[] {
  const [first] = nodes
  if (!first) return []
  const lengths = MARK_ORDER.map((type) => ({ type, length: runLength(nodes, type) })).filter(({ length }) => length > 0)
  if (lengths.length === 0) return [...(nodes[1]?.type === CITATION ? beforeCitation(literal(first)) : literal(first)), ...phrasing(nodes.slice(1))]
  const { type, length } = lengths.reduce((best, next) => (next.length > best.length ? next : best))
  const { before, inside, after } = spacesOutside(nodes.slice(0, length), type)
  return [...phrasing(before), ...(inside.length > 0 ? [wrapped(type, inside)] : []), ...phrasing([...after, ...nodes.slice(length)])]
}

function joinedText(nodes: readonly PhrasingContent[]): PhrasingContent[] {
  const out: PhrasingContent[] = []
  for (const node of nodes) {
    const last = out[out.length - 1]
    if (last?.type === 'text' && node.type === 'text') out[out.length - 1] = { type: 'text', value: last.value + node.value }
    else out.push(node)
  }
  return out
}

function withoutEdgeSpaces(nodes: readonly JSONContent[]): JSONContent[] {
  const kept = [...nodes]
  const isCode = (node: JSONContent) => node.marks?.some(({ type }) => type === 'code')
  const trimAt = (edge: 'first' | 'last'): void => {
    for (;;) {
      const at = edge === 'first' ? 0 : kept.length - 1
      const node = kept[at]
      if (node?.type !== 'text' || isCode(node)) return
      const text = edge === 'first' ? (node.text ?? '').replace(/^[ \t]+/, '') : (node.text ?? '').replace(/[ \t]+$/, '')
      if (text !== '') {
        kept[at] = { ...node, text }
        return
      }
      kept.splice(at, 1)
    }
  }
  trimAt('last')
  trimAt('first')
  return kept
}

const inline = (node: JSONContent): PhrasingContent[] => joinedText(phrasing(withoutEdgeSpaces(childrenOf(node))))

const line = (children: PhrasingContent[]): Paragraph => ({ type: 'paragraph', children })
const emptyLine = (): Paragraph => line([{ type: 'text', value: EMPTY_LINE }])
export const isEmptyParagraph = (node: JSONContent): boolean => node.type === 'paragraph' && withoutEdgeSpaces(childrenOf(node)).length === 0

function withoutTrailingLines(nodes: readonly JSONContent[]): JSONContent[] {
  const kept = [...nodes]
  while (kept.length > 0 && isEmptyParagraph(kept[kept.length - 1] as JSONContent)) kept.pop()
  return kept
}

const inside = (nodes: readonly JSONContent[]): BlockContent[] => withoutTrailingLines(nodes).map((node) => blockToMdast(node) as BlockContent)

const directiveLabel = (children: PhrasingContent[]): Paragraph[] => (children.length > 0 ? [{ ...line(children), data: { directiveLabel: true } } as Paragraph] : [])

const container = (name: string, children: BlockContent[], attributes: Record<string, string> = {}): ContainerDirective => ({ type: 'containerDirective', name, attributes, children })

const leaf = (name: string, label: string, attributes: Record<string, string> = {}): LeafDirective => ({
  type: 'leafDirective',
  name,
  attributes,
  children: label ? [{ type: 'text', value: label }] : [],
})

function itemChildren(item: JSONContent, isTask: boolean): BlockContent[] {
  const [first, ...rest] = childrenOf(item)
  if (!first) return isTask ? [emptyLine()] : []
  const body = inside(rest)
  if (!isEmptyParagraph(first)) return [blockToMdast(first) as BlockContent, ...body]
  return isTask || body.length > 0 ? [emptyLine(), ...body] : []
}

const TIGHT_IN_ITEM = ['bulletList', 'orderedList', 'taskList', 'codeBlock', 'source']
const NEVER_RIGHT_BELOW_A_LINE = ['paragraph', 'horizontalRule']

function needsBlankLines([, ...rest]: readonly JSONContent[]): boolean {
  const types = rest.map(({ type = '' }) => type)
  return types.length > 1 ? !types.every((type) => TIGHT_IN_ITEM.includes(type)) : types.some((type) => NEVER_RIGHT_BELOW_A_LINE.includes(type))
}

function list(node: JSONContent): RootContent {
  const isTask = node.type === 'taskList'
  return {
    type: 'list',
    ordered: node.type === 'orderedList',
    start: node.type === 'orderedList' ? Number(node.attrs?.start ?? 1) : null,
    spread: false,
    children: childrenOf(node).map((item) => ({
      type: 'listItem',
      spread: needsBlankLines(childrenOf(item)),
      checked: isTask ? item.attrs?.checked === true : null,
      children: itemChildren(item, isTask),
    })),
  }
}

const emptyCell = (width?: number): JSONContent => (width ? { attrs: { colwidth: [width] } } : {})
const spanOf = (cell: JSONContent, attribute: 'colspan' | 'rowspan'): number => Math.max(1, Number(cell.attrs?.[attribute] ?? 1))

function withoutSpans(node: JSONContent): JSONContent[][] {
  const laid: JSONContent[][] = childrenOf(node).map(() => [])
  for (const [top, row] of childrenOf(node).entries()) {
    for (const cell of childrenOf(row)) {
      let left = 0
      while (laid[top][left]) left += 1
      const covered = laid.slice(top, top + spanOf(cell, 'rowspan'))
      for (const cells of covered) for (let column = 0; column < spanOf(cell, 'colspan'); column += 1) cells[left + column] = emptyCell(cell.attrs?.colwidth?.[column])
      laid[top][left] = cell
    }
  }
  return laid.map((cells) => Array.from(cells, (cell) => cell ?? emptyCell()))
}

function table(node: JSONContent): RootContent {
  const rows = withoutSpans(node)
  const align = (rows[0] ?? []).map((cell): AlignType => (cell.attrs?.align as AlignType) ?? null)
  const children = rows.map(
    (cells): TableRow => ({
      type: 'tableRow',
      children: cells.map((cell) => ({
        type: 'tableCell',
        children: joinedText(childrenOf(cell).flatMap(inline).map((part) => (part.type === 'break' ? { type: 'html', value: '<br>' } : part))),
      })),
    })
  )
  const widths = sharesOf(align.map((_, column) => rows.map((cells) => cells[column]?.attrs?.colwidth?.[0]).find(Boolean)))
  return { type: 'table', align, children, ...(widths ? { data: { widths } } : {}) }
}

export function blockToMdast(node: JSONContent): RootContent {
  switch (node.type) {
    case 'heading':
      return { type: 'heading', depth: Number(node.attrs?.level ?? 1) as 1 | 2 | 3 | 4 | 5 | 6, children: inline(node) }
    case 'blockquote':
      return { type: 'blockquote', children: inside(childrenOf(node)) }
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return list(node)
    case 'codeBlock':
      return { type: 'code', lang: attr(node, 'language') || null, meta: attr(node, 'meta') || null, value: childrenOf(node).map(({ text }) => text ?? '').join('') }
    case 'horizontalRule':
      return { type: 'thematicBreak' }
    case 'table':
      return table(node)
    case 'image':
      return line([{ type: 'image', url: attr(node, 'src'), alt: attr(node, 'alt') || null, title: attr(node, 'title') || null }])
    case 'callout':
      return container(CALLOUT_DIRECTIVE, inside(childrenOf(node)), { tone: attr(node, 'tone'), ...(node.attrs?.icon ? { icon: attr(node, 'icon') } : {}) })
    case 'toggle': {
      const [summary, ...body] = childrenOf(node)
      return container(TOGGLE_DIRECTIVE, [...directiveLabel(summary ? inline(summary) : []), ...inside(body)], node.attrs?.level ? { level: attr(node, 'level') } : {})
    }
    case 'columns':
      return container(COLUMNS_DIRECTIVE, childrenOf(node).map((column) => container(COLUMN_DIRECTIVE, inside(childrenOf(column)))))
    case 'officeBlock': {
      const label = attr(node, 'label')
      const words: PhrasingContent[] = label ? [{ type: 'text', value: label }] : []
      return container(attr(node, 'kind'), [...directiveLabel(words), ...inside(childrenOf(node))], (node.attrs?.attributes as Record<string, string> | null) ?? {})
    }
    case 'pageCard':
      return leaf(PAGE_CARD_DIRECTIVE, attr(node, 'label'), { href: attr(node, 'href') })
    case 'fileCard':
      return leaf(FILE_CARD_DIRECTIVE, attr(node, 'label'), attr(node, 'href') ? { href: attr(node, 'href') } : {})
    case 'contents':
      return leaf(CONTENTS_DIRECTIVE, '')
    case 'openPoints':
      return leaf(OPEN_POINTS_DIRECTIVE, attr(node, 'label'), { project: attr(node, 'project') })
    case 'source':
      return { type: 'html', value: attr(node, 'value') }
    default:
      return isEmptyParagraph(node) ? emptyLine() : line(inline(node))
  }
}
