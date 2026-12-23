import type { JSONContent } from '@tiptap/core'
import type { Schema } from '@tiptap/pm/model'
import { Slice, type ResolvedPos } from '@tiptap/pm/model'
import type { List } from 'mdast'
import { pageContent, readPageSource, type SourceBlock } from './page-source'
import { parseMarkdown } from './page-syntax'

const SAME_ORIGIN_IMAGE = /^\/(?![/\\])/
const HARD_BREAK = /(?: {2,}|\\)$/

const blocksOf = (markdown: string): JSONContent[] => pageContent(readPageSource(markdown)).content ?? []

const cellText = (value: string): string => value.trim().replace(/\|/g, '\\|')
const tableRow = (cells: readonly string[]): string => `| ${cells.map(cellText).join(' | ')} |`

function tableOfTabs(text: string): string | null {
  const rows = text.split('\n').map((line) => line.split('\t'))
  const [head, ...body] = rows
  if (!head || head.length < 2 || body.length === 0 || body.some((cells) => cells.length !== head.length)) return null
  return [tableRow(head), tableRow(head.map(() => '---')), ...body.map(tableRow)].join('\n')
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

export function pastedText(text: string, $context: ResolvedPos, plain: boolean, schema: Schema): Slice | null {
  if (plain || $context.parent.type.spec.code || text.trim() === '') return null
  const lines = text.replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '')
  const table = tableOfTabs(lines)
  const content = table ? blocksOf(table) : readPageSource(lines.trim()).blocks.flatMap(linesApart)
  const page = schema.nodeFromJSON({ type: 'doc', content })
  const open = page.childCount === 1 && page.firstChild?.type.name === 'paragraph' ? 1 : 0
  return new Slice(page.content, open, open)
}

export function pastedHtml(html: string): string {
  const pasted = new DOMParser().parseFromString(html, 'text/html')
  for (const image of pasted.querySelectorAll('img')) if (!SAME_ORIGIN_IMAGE.test(image.getAttribute('src') ?? '')) image.remove()
  return pasted.body.innerHTML
}
