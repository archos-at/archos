import type { ListItem, Paragraph, PhrasingContent, RootContent, Table } from 'mdast'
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
const list = (items: PhrasingContent[][], start: number | null = null): RootContent => ({
  type: 'list',
  ordered: start !== null,
  start,
  spread: false,
  children: items.map((children): ListItem => ({ type: 'listItem', spread: false, children: [paragraph(children)] })),
})

const COUNTED = /^(\d+)\. $/

function bullets(items: readonly DocRun[][]): RootContent {
  const counts = items.map(([lead]) => COUNTED.exec(lead?.text ?? '')?.[1])
  const isCounted = counts.every((count) => count !== undefined)
  return isCounted ? list(items.map((runs) => inOneLine(runs.slice(1))), Number(counts[0])) : list(items.map(inOneLine))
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
      return bullets(block.items)
    case 'table':
      return table(block.head, block.rows)
    case 'rule':
      return { type: 'thematicBreak' }
  }
}

/** What a card says, as text a page can hold. A card that only acts in the chat says nothing. */
export function cardText(card: unknown, t: Translator): string {
  const blocks = cardBlocks(card, t).map(blockOf)
  let marker: 'first' | 'second' = 'first'
  return blocks
    .map((block, at) => {
      marker = block.type === 'list' && blocks[at - 1]?.type === 'list' && marker === 'first' ? 'second' : 'first'
      return writeMarkdown(block, marker)
    })
    .join('\n\n')
}
