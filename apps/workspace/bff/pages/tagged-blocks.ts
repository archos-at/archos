import { COLUMN_DIRECTIVE, COLUMNS_DIRECTIVE, CONTENTS_DIRECTIVE, FILE_CARD_DIRECTIVE, MAX_COLUMNS, TOGGLE_DIRECTIVE, toggleLevel } from '@/lib/text/page-directives'
import { calloutHead, calloutOpening } from './callout-tone'
import { isPageIcon } from './page-icon'
import { withoutBlankEdges } from './page-text'
import type { LeftOut } from './page-wire'
import { inOneCell, isFileLeftBehind, nameOfFile, oneLine, writeInline } from './tagged-inline'
import type { TaggedNode, TaggedPart } from './tagged-tree'

export interface Writing {
  readonly leftOut: LeftOut[]
  readonly inColumns?: boolean
  readonly inCell?: boolean
}

const BLOCK_OPENING = /^[ \t]*(?::{2,}[a-z]|>|#{1,6} |[-*+] |\d+[.)] |\||`{3}|\${2}|---)/

/** A block's own first line, and what lies under it after a blank line. */
function headed(inner: string): { head: string; under: string } {
  const text = inner.replace(/^[ \t]*\n/, '')
  const gap = /\n[ \t]*(?:\n|$)/.exec(text)
  const head = gap ? text.slice(0, gap.index) : text
  if (/^[ \t]*(?:\n|$)/.test(text) || BLOCK_OPENING.test(head)) return { head: '', under: withoutBlankEdges(text) }
  return { head: oneLine(head), under: gap ? withoutBlankEdges(text.slice(gap.index)) : '' }
}

const stacked = (...blocks: string[]): string => blocks.filter((block) => block.trim() !== '').join('\n\n')

const withMargin = (text: string, first: string, rest: string): string =>
  text
    .split('\n')
    .map((line, at) => {
      const margin = at === 0 ? first : rest
      return line === '' ? margin.trimEnd() : margin + line
    })
    .join('\n')

const colonsAround = (text: string): string => {
  const runs = Array.from(text.matchAll(/^[ \t>]*(?:[-*+] |\d+[.)] )?[ \t]*(:{3,})/gm), (match) => match[1]?.length ?? 0)
  return ':'.repeat(Math.max(2, ...runs) + 1)
}

function fenced(opening: string, body: string): string {
  const colons = colonsAround(body)
  return [`${colons}${opening}`, ...(body === '' ? [] : [body]), colons].join('\n')
}

const asLabel = (words: string): string => (/^(?:\\.|\[(?:\\.|[^[\]\\])*\]|[^[\]\\])*$/.test(words) ? words : words.replace(/(?<!\\)[[\]]/g, '\\$&'))

function toggle(inner: string, { sign = '', heading = '' }: { sign?: string; heading?: string } = {}): string {
  const { head, under } = headed(inner)
  const level = toggleLevel(heading.replace(/^h/, ''))
  return fenced(`${TOGGLE_DIRECTIVE}[${asLabel(sign + head)}]${level ? `{level="${level}"}` : ''}`, under)
}

const ICON_NAME = /^icons\/([a-z-]+)(?:_[a-z]+)?$/

export const nameOfIcon = (icon: string): string => ICON_NAME.exec(icon)?.[1] ?? icon

function iconText(icon: string, leftOut: LeftOut[]): string {
  if (icon === '' || isPageIcon(icon)) return icon && `${icon} `
  leftOut.push({ kind: 'icon', name: nameOfIcon(icon) })
  return ICON_NAME.test(icon) ? `![](https://www.notion.so/icons/${nameOfIcon(icon)}.svg) ` : ''
}

function callout({ attributes: { icon = '', color } }: TaggedNode, inner: string, { leftOut }: Writing): string {
  const head = calloutHead(iconText(icon, leftOut) + withoutBlankEdges(inner), color)
  return fenced(calloutOpening(head), head.rest)
}

const nodesIn = ({ parts }: TaggedNode, ...tags: string[]): TaggedNode[] =>
  parts.filter((part): part is TaggedNode => typeof part !== 'string' && tags.includes(part.tag))

function columns(node: TaggedNode, writing: Writing): string {
  const bodies = nodesIn(node, 'column').map((column) => withoutBlankEdges(writeParts(column.parts, { ...writing, inColumns: true })))
  if (writing.inColumns || bodies.length < 2 || bodies.length > MAX_COLUMNS) return stacked(...bodies)
  return fenced(COLUMNS_DIRECTIVE, bodies.map((body) => fenced(COLUMN_DIRECTIVE, body)).join('\n'))
}

function item(marker: string, inner: string): string {
  const { head, under } = headed(inner)
  const gap = head === '' || under === '' ? '' : /^(?:[-*+]|\d+[.)]) /.test(under) ? '\n' : '\n\n'
  return withMargin(head + gap + under, marker, ' '.repeat(marker.indexOf(' ') + 1))
}

const list = (node: TaggedNode, writing: Writing): string =>
  nodesIn(node, 'li')
    .map((one, at) => item(node.tag === 'ol' ? `${at + 1}. ` : '- ', writeParts(one.parts, writing)))
    .join('\n')

function table(node: TaggedNode, writing: Writing): string {
  const cell = ({ parts }: TaggedNode): string => inOneCell(writeParts(parts, { ...writing, inCell: true })).replace(/(?<!\\)\|/g, '\\|')
  const rows = nodesIn(node, 'tr').map((row) => nodesIn(row, 'th', 'td').map(cell))
  const width = Math.max(0, ...rows.map((row) => row.length))
  if (width === 0) return ''
  const all = node.attributes['header-row'] === 'false' ? [[], ...rows] : rows
  const line = (cells: readonly string[]): string => `| ${Array.from({ length: width }, (_, at) => cells[at] ?? '').join(' | ')} |`
  const [header = [], ...body] = all
  return [line(header), line(Array.from({ length: width }, () => '---')), ...body.map(line)].join('\n')
}

function meetingNotes(node: TaggedNode, writing: Writing): string {
  const section = (name: string): string => stacked(...nodesIn(node, `meeting-notes-section-${name}`).map(({ parts }) => withoutBlankEdges(writeParts(parts, writing))))
  const title = oneLine(writeParts(node.parts.filter((part) => typeof part === 'string' || !part.tag.startsWith('meeting-notes-')), writing))
  if (nodesIn(node, 'meeting-notes-section-transcript').length > 0) writing.leftOut.push({ kind: 'transcript', name: title })
  return stacked(title && `### ${title}`, section('summary'), section('notes'))
}

type WriteBlock = (node: TaggedNode, inner: string, writing: Writing) => string

const heading: WriteBlock = ({ tag }, inner) => {
  const { head, under } = headed(inner)
  return stacked(head && `${'#'.repeat(Number(tag.slice(1)))} ${head}`, under)
}
const unwrapped: WriteBlock = (_, inner) => withoutBlankEdges(inner)

const BLOCKS: Readonly<Record<string, WriteBlock>> = {
  p: unwrapped,
  h1: heading,
  h2: heading,
  h3: heading,
  h4: heading,
  quote: (_, inner) => withMargin(withoutBlankEdges(inner), '> ', '> '),
  toggle: ({ attributes: { heading } }, inner) => toggle(inner, { heading }),
  tab: ({ attributes: { icon = '' } }, inner, { leftOut }) => toggle(inner, { sign: iconText(icon, leftOut) }),
  tabs: unwrapped,
  callout,
  columns: (node, _, writing) => columns(node, writing),
  ul: (node, _, writing) => list(node, writing),
  ol: (node, _, writing) => list(node, writing),
  todo: ({ attributes }, inner) => item(`- [${attributes.checked === 'true' ? 'x' : ' '}] `, inner),
  equation: (_, inner) => `$$\n${inner.trim()}\n$$`,
  table: (node, _, writing) => table(node, writing),
  'table-of-contents': () => `::${CONTENTS_DIRECTIVE}`,
  mail: unwrapped,
  'meeting-notes': (node, _, writing) => meetingNotes(node, writing),
  'synced-block': unwrapped,
  'synced-block-reference': unwrapped,
}

const STANDS_ALONE = new Set(['image', 'pdf', 'file', 'audio', 'video', 'bookmark', 'embed', 'external_object_instance', 'page', 'folder', 'database', 'custom-block'])

const HOLDS_ONLY_ITS_NODES = new Set(['columns', 'ul', 'ol', 'table', 'meeting-notes'])

/** The place a file had on its page, which waits here for the person to bring it. */
const placeOfFile = (name: string): string => `::${FILE_CARD_DIRECTIVE}[${asLabel(name)}]`

const withoutMargin = (text: string, margin: string): string => (margin === '' ? text : text.replaceAll(`\n${margin}`, '\n'))

const MARKER = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?$/

class Page {
  text = ''
  private ended: string | null = null

  addText(part: string): void {
    const text = this.ended === null ? part : part.replace(/^(?:[ \t]*(?:\n|$))+/, '')
    if (text === '') return
    if (this.ended !== null) this.text += '\n\n'
    this.text += text
    this.ended = null
  }

  addBlock(tag: string, margin: string, block: string): void {
    if (block === '') return
    const line = /[^\n]*$/.exec(this.text)?.[0] ?? ''
    if (this.ended === null && MARKER.test(line)) {
      this.text += withMargin(block, '', ' '.repeat(/^[ \t]*\S+[ \t]+/.exec(line)?.[0].length ?? 2))
    } else {
      const before = this.text.replace(/\s+$/, '')
      const gap = tag === 'todo' && this.ended === 'todo' ? '\n' : '\n\n'
      this.text = `${before}${before === '' ? '' : gap}${withMargin(block, margin, margin)}`
    }
    this.ended = tag
  }

  margin(): string {
    return /(?:^|\n)([ \t]*)$/.exec(this.text)?.[1] ?? ''
  }
}

const PLAIN_COLORS = new Set(['', 'default'])

const PIECES = new Set(['column', 'li', 'tr', 'td', 'th', 'colgroup', 'col'])

function nameStyle({ tag, attributes: { color = '' }, parts }: TaggedNode, leftOut: LeftOut[]): void {
  const name = tag === 'u' ? 'underline' : color.replace(/_(?:bg|background)$/, '')
  const staysAsItIs = PLAIN_COLORS.has(name) || (['callout', 'tr'].includes(tag) && name === 'gray')
  if (!staysAsItIs && !leftOut.some((left) => left.kind === 'style' && left.name === name)) leftOut.push({ kind: 'style', name })
  for (const part of parts) if (typeof part !== 'string' && PIECES.has(part.tag)) nameStyle(part, leftOut)
}

export function writeParts(parts: readonly TaggedPart[], writing: Writing): string {
  const page = new Page()
  parts.forEach((part, at) => {
    if (typeof part === 'string') return page.addText(part)
    nameStyle(part, writing.leftOut)
    const margin = page.margin()
    const inner = HOLDS_ONLY_ITS_NODES.has(part.tag) ? '' : withoutMargin(writeParts(part.parts, writing), margin)
    const write = BLOCKS[part.tag]
    if (write) return page.addBlock(part.tag, margin, write(part, inner, writing))
    const words = writeInline(part, inner, { before: page.text, next: parts[at + 1], leftOut: writing.leftOut })
    if (STANDS_ALONE.has(part.tag)) page.addBlock(part.tag, margin, isFileLeftBehind(part) && !writing.inCell ? placeOfFile(nameOfFile(part, inner)) : words)
    else page.addText(words)
  })
  return page.text
}
