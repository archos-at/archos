import type { JSONContent } from '@tiptap/core'
import type { Schema } from '@tiptap/pm/model'
import { Slice, type ResolvedPos } from '@tiptap/pm/model'
import type { List } from 'mdast'
import { parseDelimited } from '@/lib/text/delimited'
import { TOGGLE_DIRECTIVE } from '@/lib/text/page-directives'
import { SUMMARY_MARK, withDirectives } from '../../page-import/lib/nested-blocks'
import { pageContent, readPageSource, type SourceBlock } from './page-source'
import { parseMarkdown } from './page-syntax'
import { withElementsOfPage, withoutFrames } from './pasted-elements'
import { withListsOfOffice } from './pasted-lists'
import { sortedPictures, type PastedPictures } from './pasted-pictures'

const HARD_BREAK = /(?: {2,}|\\)$/
const HOLDERS = /<(?:aside|details)\b/i
const SUMMARY_LINE = new RegExp(`^([ \\t]*:{3,}${TOGGLE_DIRECTIVE})\\n[ \\t]*${SUMMARY_MARK} ?(.*)$`, 'gm')

const blocksOf = (markdown: string): JSONContent[] => pageContent(readPageSource(markdown)).content ?? []

const cellOf = (value: string): JSONContent => {
  const lines = value.split('\n').filter((line) => line.trim() !== '')
  const content = lines.flatMap((line, at) => [...(at > 0 ? [{ type: 'hardBreak' }] : []), { type: 'text', text: line.trim() }])
  return { type: 'tableCell', content: [{ type: 'paragraph', content }] }
}

function tableOfTabs(text: string, isInCell: boolean): JSONContent | null {
  if (!text.includes('\t')) return null
  const { rows } = parseDelimited(text, { delimiter: '\t', maxRows: Infinity })
  const isTable = rows.length > (isInCell ? 0 : 1) && rows.every((row) => row.length > 1) && rows.some(([first]) => first?.trim() !== '')
  if (!isTable) return null
  const width = Math.max(...rows.map((row) => row.length))
  return { type: 'table', content: rows.map((row) => ({ type: 'tableRow', content: Array.from({ length: width }, (_, column) => cellOf(row[column] ?? '')) })) }
}

const listOf = (markdown: string): List | null => {
  const [first, ...others] = parseMarkdown(markdown).children
  return first?.type === 'list' && others.length === 0 ? first : null
}

function runsOfOneKind(raw: string): string[] {
  const items = listOf(raw)?.children ?? []
  const runs: string[] = []
  items.forEach((item, index) => {
    const isTask = typeof item.checked === 'boolean'
    const text = raw.slice(item.position?.start.offset, item.position?.end.offset)
    const goesOn = index > 0 && isTask === (typeof items[index - 1]?.checked === 'boolean')
    if (goesOn) runs[runs.length - 1] += `\n${text}`
    else runs.push(text)
  })
  return runs
}

function linesApart({ raw, content }: SourceBlock): JSONContent[] {
  if (content.type === 'paragraph' && raw.includes('\n')) return raw.split('\n').flatMap((line) => blocksOf(line.trim().replace(HARD_BREAK, '')))
  if (content.type === 'source' && listOf(raw)) return runsOfOneKind(raw).flatMap(blocksOf)
  return [content]
}

const withHoldersOfPage = (text: string): string =>
  HOLDERS.test(text) ? withDirectives(text).replace(SUMMARY_LINE, (_, opening: string, summary: string) => `${opening}[${summary.replace(/[[\]]/g, '\\$&')}]`) : text

const isInCell = ($at: ResolvedPos): boolean => Array.from({ length: $at.depth }, (_, depth) => $at.node(depth + 1)).some(({ type }) => type.name === 'tableCell' || type.name === 'tableHeader')

export function pastedText(text: string, $context: ResolvedPos, plain: boolean, schema: Schema): Slice | null {
  if (plain || $context.parent.type.spec.code || text.trim() === '') return null
  const lines = text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '')
  const table = tableOfTabs(lines, isInCell($context))
  const content = table ? [table] : readPageSource(withHoldersOfPage(lines.trim())).blocks.flatMap(linesApart)
  const page = schema.nodeFromJSON({ type: 'doc', content })
  const open = page.childCount === 1 && page.firstChild?.type.name === 'paragraph' ? 1 : 0
  return new Slice(page.content, open, open)
}

export interface PastedHtml extends PastedPictures {
  readonly html: string
}

export function pastedHtml(html: string, origin: string): PastedHtml {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  if (!body.querySelector('[data-pm-slice]')) {
    withoutFrames(body)
    withListsOfOffice(body)
    withElementsOfPage(body, origin)
  }
  const pictures = sortedPictures(body, origin)
  return { html: body.innerHTML, ...pictures }
}
