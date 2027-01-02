import type { List, ListItem, Paragraph, PhrasingContent, RootContent, Table } from 'mdast'
import { writeMarkdown } from '@/features/documents/pages/lib/page-syntax'
import type { Translator } from '@/i18n/translate'
import type { DocBlock, DocRun } from '@/lib/answer-export/blocks'
import { cardBlocks } from '@/lib/answer-export/cards'

const LINE_BREAK = /\s*\n\s*/

function phrasing({ text, bold, italic, mono }: DocRun): PhrasingContent[] {
  if (mono) return [{ type: 'inlineCode', value: text.replace(/\n/g, ' ') }]
  const lines = text.split(LINE_BREAK).flatMap((line, at): PhrasingContent[] => [...(at > 0 ? [{ type: 'break' as const }] : []), { type: 'text', value: line }])
  const slanted: PhrasingContent[] = italic ? [{ type: 'emphasis', children: lines }] : lines
  return bold ? [{ type: 'strong', children: slanted }] : slanted
}

const inOneLine = (runs: readonly DocRun[]): PhrasingContent[] => runs.flatMap((run) => phrasing({ ...run, text: run.text.split(LINE_BREAK).join(' ') }))

const paragraph = (children: PhrasingContent[]): Paragraph => ({ type: 'paragraph', children })
const list = (items: PhrasingContent[][], start: number | null = null): List => ({
  type: 'list',
  ordered: start !== null,
  start,
  spread: false,
  children: items.map((children): ListItem => ({ type: 'listItem', spread: false, children: [paragraph(children)] })),
})

const COUNTED = /^(\d+)\. $/

function bullets(items: readonly DocRun[][], levels: readonly number[] = items.map(() => 0)): List {
  const tops = items.flatMap((_, at) => (levels[at] === levels[0] ? [at] : []))
  const counts = tops.map((at) => COUNTED.exec(items[at][0]?.text ?? '')?.[1])
  const isCounted = counts.every((count) => count !== undefined)
  const points = list(tops.map((at) => inOneLine(isCounted ? items[at].slice(1) : items[at])), isCounted ? Number(counts[0]) : null)
  points.children.forEach((point, nth) => {
    const [from, to] = [tops[nth] + 1, tops[nth + 1]]
    const below = items.slice(from, to)
    if (below.length > 0) point.children.push(bullets(below, levels.slice(from, to)))
  })
  return points
}

const isLabelAndValue = (row: readonly DocRun[][]): boolean => row.length === 2

function table(head: readonly string[] | undefined, rows: readonly DocRun[][][]): RootContent {
  if (!head && rows.every(isLabelAndValue)) {
    return list(rows.map(([label = [], value = []]) => [...inOneLine(label.map((run) => ({ ...run, bold: true }))), { type: 'text', value: ': ' }, ...inOneLine(value)]))
  }
  const width = Math.max(...rows.map((row) => row.length), head?.length ?? 0)
  const named = head ?? Array.from({ length: width }, () => '')
  const lines = [named.map((text) => [{ text }]), ...rows]
  const written: Table = {
    type: 'table',
    children: lines.map((row) => ({ type: 'tableRow', children: row.map((runs) => ({ type: 'tableCell', children: inOneLine(runs) })) })),
  }
  return written
}

function blockOf(block: DocBlock): RootContent {
  switch (block.kind) {
    case 'heading':
      return { type: 'heading', depth: block.level, children: [{ type: 'text', value: block.text }] }
    case 'paragraph': {
      const words = paragraph(block.runs.flatMap(phrasing))
      return block.style === 'quote' ? { type: 'blockquote', children: [words] } : words
    }
    case 'bullets':
      return bullets(block.items, block.levels)
    case 'table':
      return table(block.head, block.rows)
    case 'rule':
      return { type: 'thematicBreak' }
  }
}

/** What a card says, as text a page can hold. A card that only acts in the chat says nothing. */
export const cardText = (card: unknown, t: Translator): string => markdownOf(cardBlocks(card, t))

/** The same without its heading, for a reader who sees the title above it. */
export const cardBodyText = (card: unknown, t: Translator): string => markdownOf(cardBlocks(card, t).slice(1))

function markdownOf(said: readonly DocBlock[]): string {
  const blocks = said.map(blockOf)
  let marker: 'first' | 'second' = 'first'
  return blocks
    .map((block, at) => {
      marker = block.type === 'list' && blocks[at - 1]?.type === 'list' && marker === 'first' ? 'second' : 'first'
      return writeMarkdown(block, marker)
    })
    .join('\n\n')
}
