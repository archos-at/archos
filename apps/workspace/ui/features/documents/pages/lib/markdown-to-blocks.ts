import type { JSONContent } from '@tiptap/core'
import type { BlockContent, DefinitionContent, Definition, List, ListItem, Paragraph, PhrasingContent, Root, RootContent, Table } from 'mdast'
import type { ContainerDirective, LeafDirective, TextDirective } from 'mdast-util-directive'
import { pageIconIn } from '@/lib/pages/page-icon'
import { ENERGY_CLASS_DIRECTIVE, PLACE_DIRECTIVE, PROJECT_DIRECTIVE, isDirectiveBlock, isDirectiveMarker } from '@/lib/text/answer-directives'
import { widthsWritten } from '@/lib/text/markdown-table'
import { CITE_DIRECTIVE } from '@/lib/text/page-citations'
import { CALLOUT_DIRECTIVE, COLUMN_DIRECTIVE, COLUMNS_DIRECTIVE, CONTENTS_DIRECTIVE, FILE_CARD_DIRECTIVE, OPEN_POINTS_DIRECTIVE, PAGE_CARD_DIRECTIVE, PERSON_DIRECTIVE, TOGGLE_DIRECTIVE, toggleLevel } from '@/lib/text/page-directives'
import { documentIdIn, isCalloutTone, isRenderedFence } from './page-elements'
import { CITATION, citationIn } from './page-citations'
import { plainTextOf, writeMarkdown } from './page-syntax'

type Mark = NonNullable<JSONContent['marks']>[number]
type Blocks = readonly (RootContent | BlockContent | DefinitionContent)[]

class NoBlockForIt extends Error {}

export const EMPTY_LINE = '\u00a0'

const ALERT_TONES: Record<string, string> = { NOTE: 'note', TIP: 'tip', WARNING: 'warning', CAUTION: 'warning', IMPORTANT: 'important' }
const ALERT = /^\[!(NOTE|TIP|WARNING|CAUTION|IMPORTANT)\][ \t]*(?:\n|$)/
const HTML_BREAK = /^<br\s*\/?>$/i

export interface Reading {
  readonly source: string
  readonly definitions: ReadonlyMap<string, Definition>
}

export function readingOf(source: string, tree: Root): Reading {
  const definitions = new Map<string, Definition>()
  for (const node of tree.children) if (node.type === 'definition' && !definitions.has(node.identifier)) definitions.set(node.identifier, node)
  return { source, definitions }
}

const rawOf = (node: { position?: { start: { offset?: number }; end: { offset?: number } } }, { source }: Reading): string =>
  source.slice(node.position?.start.offset ?? 0, node.position?.end.offset ?? 0)

const withContent = (type: string, content: JSONContent[], attrs?: JSONContent['attrs']): JSONContent => ({
  type,
  ...(attrs ? { attrs } : {}),
  ...(content.length > 0 ? { content } : {}),
})

const marked = (nodes: JSONContent[], mark: Mark): JSONContent[] =>
  nodes.map((node) => (node.type === 'text' || node.type === CITATION ? { ...node, marks: [...(node.marks ?? []), mark] } : node))

const textNode = (value: string): JSONContent[] => (value === '' ? [] : [{ type: 'text', text: value.replace(/\n/g, ' ') }])

const rawInline = (value: string): JSONContent[] => [{ type: 'rawInline', attrs: { value } }]

function linked(url: string, title: string | null | undefined, children: readonly PhrasingContent[], reading: Reading): JSONContent[] {
  const label = children.map(plainTextOf).join('')
  if (documentIdIn(url) && !title && children.every((child) => child.type === 'text')) return [{ type: 'documentLink', attrs: { href: url, label } }]
  return marked(inline(children, reading), { type: 'link', attrs: { href: url, title: title ?? null } })
}

function textDirective(node: TextDirective, reading: Reading): JSONContent[] {
  const label = node.children.map(plainTextOf).join('')
  const attributes = node.attributes ?? {}
  if (node.name === PERSON_DIRECTIVE && label && attributes.user) return [{ type: 'person', attrs: { user: attributes.user, label } }]
  const citation = node.name === CITE_DIRECTIVE ? citationIn(label, attributes) : null
  if (citation) return [{ type: CITATION, attrs: { ...citation } }]
  const known = isDirectiveMarker(node.name) || ((node.name === PROJECT_DIRECTIVE || node.name === ENERGY_CLASS_DIRECTIVE || node.name === PLACE_DIRECTIVE) && label !== '')
  if (known) return rawInline(rawOf(node, reading))
  return textNode(rawOf(node, reading))
}

function inline(nodes: readonly PhrasingContent[], reading: Reading): JSONContent[] {
  const found = nodes.flatMap((node): JSONContent[] => {
    switch (node.type) {
      case 'text':
        return textNode(node.value)
      case 'strong':
        return marked(inline(node.children, reading), { type: 'bold' })
      case 'emphasis':
        return marked(inline(node.children, reading), { type: 'italic' })
      case 'delete':
        return marked(inline(node.children, reading), { type: 'strike' })
      case 'inlineCode':
        return node.value === '' ? [] : [{ type: 'text', text: node.value.replace(/\n/g, ' '), marks: [{ type: 'code' }] }]
      case 'break':
        return [{ type: 'hardBreak' }]
      case 'inlineMath':
        return [{ type: 'inlineMath', attrs: { value: node.value } }]
      case 'link':
        return linked(node.url, node.title, node.children, reading)
      case 'linkReference': {
        const target = reading.definitions.get(node.identifier)
        return target ? linked(target.url, target.title, node.children, reading) : textNode(rawOf(node, reading))
      }
      case 'textDirective':
        return textDirective(node, reading)
      case 'html':
        return HTML_BREAK.test(node.value) ? [{ type: 'hardBreak' }] : rawInline(node.value)
      default:
        return rawInline(rawOf(node, reading))
    }
  })
  return joined(found)
}

const sameMarks = (one: JSONContent, other: JSONContent): boolean => JSON.stringify(one.marks ?? []) === JSON.stringify(other.marks ?? [])

function joined(nodes: readonly JSONContent[]): JSONContent[] {
  const out: JSONContent[] = []
  for (const node of nodes) {
    const last = out[out.length - 1]
    if (last?.type === 'text' && node.type === 'text' && sameMarks(last, node)) out[out.length - 1] = { ...last, text: `${last.text}${node.text}` }
    else out.push(node)
  }
  return out
}

function paragraph(node: Paragraph, reading: Reading): JSONContent {
  const [only] = node.children
  if (node.children.length === 1 && only?.type === 'image') return { type: 'image', attrs: { src: only.url, alt: only.alt ?? null, title: only.title ?? null } }
  if (node.children.length === 1 && only?.type === 'text' && only.value === EMPTY_LINE) return { type: 'paragraph' }
  return withContent('paragraph', inline(node.children, reading))
}

function alertIn(children: Blocks): { tone: string; children: Blocks } | null {
  const [first, ...rest] = children
  if (first?.type !== 'paragraph') return null
  const [lead, ...others] = first.children
  const match = lead?.type === 'text' ? ALERT.exec(lead.value) : null
  if (!match || lead?.type !== 'text') return null
  const value = lead.value.slice(match[0].length)
  const words: PhrasingContent[] = value === '' ? others : [{ ...lead, value }, ...others]
  return { tone: ALERT_TONES[match[1] as string] as string, children: words.length > 0 ? [{ ...first, children: words }, ...rest] : rest }
}

function listItem(item: ListItem, type: 'listItem' | 'taskItem', reading: Reading): JSONContent {
  const content = nested(item.children, reading)
  const led = content[0]?.type === 'paragraph' ? content : [{ type: 'paragraph' }, ...content]
  return { type, ...(type === 'taskItem' ? { attrs: { checked: item.checked === true } } : {}), content: led }
}

const isTask = ({ checked }: ListItem): boolean => typeof checked === 'boolean'

function listsIn(node: List): List[] {
  const runs: List[] = []
  for (const item of node.children) {
    const run = runs[runs.length - 1]
    if (!run || isTask(run.children[0] as ListItem) !== isTask(item)) runs.push({ ...node, children: [item], position: item.position })
    else runs[runs.length - 1] = { ...run, children: [...run.children, item], position: run.position && item.position && { ...run.position, end: item.position.end } }
  }
  return runs
}

/** Markdown keeps points and checkboxes that follow each other in one list; a page has a list of each. */
export const eachListApart = (nodes: Blocks): Blocks => nodes.flatMap((node) => (node.type === 'list' && !node.ordered ? listsIn(node) : [node]))

function list(node: List, reading: Reading): JSONContent {
  const tasks = node.children.filter(isTask).length
  if (tasks > 0 && node.ordered) throw new NoBlockForIt()
  const items = node.children.map((item) => listItem(item, tasks > 0 ? 'taskItem' : 'listItem', reading))
  if (tasks > 0) return { type: 'taskList', content: items }
  return node.ordered ? { type: 'orderedList', attrs: { start: node.start ?? 1 }, content: items } : { type: 'bulletList', content: items }
}

function table(node: Table, reading: Reading): JSONContent {
  const width = Math.max(...node.children.map(({ children }) => children.length))
  const widths = widthsWritten(rawOf(node, reading))
  return {
    type: 'table',
    content: node.children.map((row, at) => ({
      type: 'tableRow',
      content: Array.from({ length: width }, (_, column) => ({
        type: at === 0 ? 'tableHeader' : 'tableCell',
        attrs: { align: node.align?.[column] ?? null, ...(widths?.[column] ? { colwidth: [widths[column]] } : {}) },
        content: [withContent('paragraph', inline(row.children[column]?.children ?? [], reading))],
      })),
    })),
  }
}

function labelled(node: ContainerDirective): { label: PhrasingContent[]; body: Blocks } {
  const [first, ...rest] = node.children
  const isLabel = first?.type === 'paragraph' && (first.data as { directiveLabel?: boolean } | undefined)?.directiveLabel === true
  return isLabel ? { label: first.children, body: rest } : { label: [], body: node.children }
}

const atLeastALine = (content: JSONContent[]): JSONContent[] => (content.length > 0 ? content : [{ type: 'paragraph' }])

const onlyAttributes = (node: ContainerDirective | LeafDirective, allowed: readonly string[]): boolean =>
  Object.keys(node.attributes ?? {}).every((name) => allowed.includes(name))

function container(node: ContainerDirective, reading: Reading): JSONContent {
  const { label, body } = labelled(node)
  const inside = () => atLeastALine(blocks(body, reading))
  if (node.name === CALLOUT_DIRECTIVE && label.length === 0 && onlyAttributes(node, ['tone', 'icon'])) {
    const { tone, icon } = node.attributes ?? {}
    return { type: 'callout', attrs: { tone: isCalloutTone(tone) ? tone : 'note', icon: pageIconIn(icon) }, content: inside() }
  }
  const level = toggleLevel(node.attributes?.level)
  if (node.name === TOGGLE_DIRECTIVE && onlyAttributes(node, level ? ['level'] : [])) return { type: 'toggle', attrs: { level }, content: [withContent('toggleSummary', inline(label, reading)), ...inside()] }
  if (node.name === COLUMNS_DIRECTIVE && label.length === 0 && onlyAttributes(node, [])) {
    const columns = body.filter((child): child is ContainerDirective => child.type === 'containerDirective' && child.name === COLUMN_DIRECTIVE)
    if (columns.length !== body.length || columns.length < 2) throw new NoBlockForIt()
    return { type: 'columns', content: columns.map((column) => ({ type: 'column', content: atLeastALine(blocks(column.children, reading)) })) }
  }
  if (isDirectiveBlock(node.name)) {
    return {
      type: 'officeBlock',
      attrs: { kind: node.name, label: label.map(plainTextOf).join(''), attributes: Object.keys(node.attributes ?? {}).length > 0 ? node.attributes : null },
      content: inside(),
    }
  }
  throw new NoBlockForIt()
}

function leaf(node: LeafDirective): JSONContent {
  const label = node.children.map(plainTextOf).join('')
  const { href, project } = node.attributes ?? {}
  if ((node.name === PAGE_CARD_DIRECTIVE || node.name === FILE_CARD_DIRECTIVE) && documentIdIn(href) && onlyAttributes(node, ['href'])) {
    return { type: node.name === PAGE_CARD_DIRECTIVE ? 'pageCard' : 'fileCard', attrs: { href, label } }
  }
  if (node.name === FILE_CARD_DIRECTIVE && label && onlyAttributes(node, [])) return { type: 'fileCard', attrs: { href: '', label } }
  if (node.name === CONTENTS_DIRECTIVE && !label && onlyAttributes(node, [])) return { type: 'contents' }
  if (node.name === OPEN_POINTS_DIRECTIVE && project && onlyAttributes(node, ['project'])) return { type: 'openPoints', attrs: { project, label } }
  throw new NoBlockForIt()
}

const isWrittenAlone = (node: Blocks[number]): boolean => node.type === 'html' || node.type === 'math' || (node.type === 'code' && isRenderedFence(node.lang))
const nested = (children: Blocks, reading: Reading): JSONContent[] =>
  eachListApart(children).map((child) => (isWrittenAlone(child) ? { type: 'source', attrs: { value: writeMarkdown(child as RootContent) } } : block(child, reading)))

function block(node: Blocks[number], reading: Reading): JSONContent {
  switch (node.type) {
    case 'paragraph':
      return paragraph(node, reading)
    case 'heading':
      return withContent('heading', inline(node.children, reading), { level: node.depth })
    case 'blockquote': {
      const alert = alertIn(node.children)
      if (alert) return { type: 'callout', attrs: { tone: alert.tone }, content: atLeastALine(nested(alert.children, reading)) }
      return { type: 'blockquote', content: atLeastALine(nested(node.children, reading)) }
    }
    case 'list':
      return list(node, reading)
    case 'code':
      if (isRenderedFence(node.lang)) throw new NoBlockForIt()
      return withContent('codeBlock', node.value === '' ? [] : [{ type: 'text', text: node.value }], { language: node.lang ?? null, meta: node.meta ?? null })
    case 'thematicBreak':
      return { type: 'horizontalRule' }
    case 'table':
      return table(node, reading)
    case 'containerDirective':
      return container(node, reading)
    case 'leafDirective':
      return leaf(node)
    default:
      throw new NoBlockForIt()
  }
}

export function blockOrSource(node: Blocks[number], reading: Reading): JSONContent {
  try {
    return block(node, reading)
  } catch (error) {
    if (error instanceof NoBlockForIt) return { type: 'source', attrs: { value: rawOf(node, reading) } }
    throw error
  }
}

const blocks = (children: Blocks, reading: Reading): JSONContent[] => eachListApart(children).map((child) => blockOrSource(child, reading))
