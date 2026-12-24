import type { List, Nodes, RootContent, Table } from 'mdast'
import {
  CALLOUT_DIRECTIVE,
  COLUMNS_DIRECTIVE,
  COLUMN_DIRECTIVE,
  CONTENTS_DIRECTIVE,
  PERSON_DIRECTIVE,
  TOGGLE_DIRECTIVE,
  calloutTone,
  isCardDirective,
} from '@/lib/text/page-directives'
import { withoutCitations } from '@/lib/text/page-citations'
import { pageTree } from '@/lib/text/page-tree'
import { pageIconIn } from './page-icon'
import type { OpeningBlock, OpeningRun, PageOpening } from './opening-wire'

const MOST_LINES = 18
const LINE_LETTERS = 60
const BLOCK_LETTERS = 240
const TABLE_ROWS = 5
const TABLE_COLUMNS = 4
const CELL_LETTERS = 40
const CODE_LINES = 6
const DEEPEST_ITEM = 2
const DRAWN_FENCES: ReadonlySet<string> = new Set(['mermaid', 'excalidraw', 'html'])
const PICTURE_OF_DOCUMENT = /^\/api\/documents\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\/file$/i

const linesOf = (letters: number): number => Math.max(1, Math.ceil(letters / LINE_LETTERS))
const lettersOf = (runs: readonly OpeningRun[]): number => runs.reduce((sum, { text }) => sum + text.length, 0)

const writtenAs = ({ position }: Nodes, source: string): string => source.slice(position?.start.offset ?? 0, position?.end.offset ?? 0)

function runsIn(node: Nodes, source: string, look?: OpeningRun['look']): OpeningRun[] {
  const inside = (children: readonly Nodes[], as = look): OpeningRun[] => children.flatMap((child) => runsIn(child, source, as))
  const run = (text: string, as = look): OpeningRun[] => (text === '' ? [] : [as ? { text, look: as } : { text }])
  switch (node.type) {
    case 'text':
      return run(node.value.replace(/\s+/g, ' '))
    case 'inlineCode':
    case 'inlineMath':
      return run(node.value, 'code')
    case 'break':
      return run('\n')
    case 'strong':
      return inside(node.children, 'strong')
    case 'link':
      return inside(node.children, 'link')
    case 'textDirective':
      return node.name === PERSON_DIRECTIVE ? inside(node.children, 'link') : run(writtenAs(node, source))
    default:
      return 'children' in node ? inside(node.children) : []
  }
}

function shortened(runs: readonly OpeningRun[]): OpeningRun[] {
  const kept: OpeningRun[] = []
  let left = BLOCK_LETTERS
  for (const run of runs) {
    if (left <= 0) break
    const text = run.text.slice(0, left)
    left -= text.length
    const last = kept.at(-1)
    if (last && last.look === run.look) last.text += text
    else kept.push({ ...run, text })
  }
  return kept
}

const isLabel = (node: Nodes): boolean => node.type === 'paragraph' && Boolean((node.data as { directiveLabel?: boolean } | undefined)?.directiveLabel)

class Opening {
  private left = MOST_LINES

  constructor(private readonly source: string) {}

  blocksOf(nodes: readonly Nodes[]): OpeningBlock[] {
    const blocks: OpeningBlock[] = []
    for (const node of nodes) {
      if (this.left <= 0) break
      blocks.push(...this.blockOf(node))
    }
    return blocks
  }

  private wordsIn(node: Nodes): OpeningRun[] {
    return shortened(runsIn(node, this.source))
  }

  private plain(node: Nodes): string {
    return runsIn(node, this.source).map(({ text }) => text).join('').trim()
  }

  private taking<T extends OpeningBlock>(block: T, lines = 1): T[] {
    this.left -= lines
    return [block]
  }

  private worded(kind: 'text' | 'quote' | 'toggle', runs: OpeningRun[]): OpeningBlock[] {
    return lettersOf(runs) === 0 ? [] : this.taking({ kind, runs }, linesOf(lettersOf(runs)))
  }

  private itemsOf(list: List, depth = 0): OpeningBlock[] {
    const items: OpeningBlock[] = []
    for (const [at, item] of list.children.entries()) {
      if (this.left <= 0) break
      const [first, ...rest] = item.children
      const checked = item.checked === true ? 'done' : 'open'
      const mark = typeof item.checked === 'boolean' ? checked : list.ordered ? (list.start ?? 1) + at : 'bullet'
      const runs = first?.type === 'paragraph' ? this.wordsIn(first) : []
      items.push(...this.taking({ kind: 'item', mark, depth, runs }, linesOf(lettersOf(runs))))
      const under = first?.type === 'paragraph' ? rest : item.children
      if (depth < DEEPEST_ITEM) items.push(...under.filter((node) => node.type === 'list').flatMap((node) => this.itemsOf(node, depth + 1)))
    }
    return items
  }

  private tableOf({ children }: Table): OpeningBlock[] {
    const rows = children.slice(0, TABLE_ROWS).map((row) => row.children.slice(0, TABLE_COLUMNS).map((cell) => this.plain(cell).slice(0, CELL_LETTERS)))
    return this.taking({ kind: 'table', rows }, rows.length)
  }

  private containerOf(name: string, { tone, icon }: Readonly<Record<string, string | null | undefined>>, children: readonly RootContent[]): OpeningBlock[] {
    if (name === CALLOUT_DIRECTIVE) return this.taking({ kind: 'callout', tone: calloutTone(tone), icon: pageIconIn(icon), blocks: this.blocksOf(children) })
    if (name === TOGGLE_DIRECTIVE) return children.filter(isLabel).flatMap((label) => this.worded('toggle', this.wordsIn(label)))
    if (name !== COLUMNS_DIRECTIVE) return this.blocksOf(children)
    const before = this.left
    const after: number[] = []
    const columns = children.flatMap((child) => {
      if (child.type !== 'containerDirective' || child.name !== COLUMN_DIRECTIVE) return []
      this.left = before
      const blocks = this.blocksOf(child.children)
      after.push(this.left)
      return [blocks]
    })
    this.left = Math.min(before, ...after)
    return [{ kind: 'columns', columns }]
  }

  private blockOf(node: Nodes): OpeningBlock[] {
    switch (node.type) {
      case 'heading': {
        const runs = this.wordsIn(node)
        return lettersOf(runs) === 0 ? [] : this.taking({ kind: 'heading', level: Math.min(node.depth, 3) as 1 | 2 | 3, runs }, 2)
      }
      case 'paragraph': {
        const pictures = node.children.flatMap((child) => (child.type === 'image' ? (PICTURE_OF_DOCUMENT.exec(child.url)?.[1] ?? []) : []))
        return [...pictures.flatMap((documentId) => this.taking({ kind: 'picture', documentId }, 5)), ...this.worded('text', this.wordsIn(node))]
      }
      case 'list':
        return this.itemsOf(node)
      case 'blockquote':
        return node.children.flatMap((child) => this.worded('quote', this.wordsIn(child)))
      case 'table':
        return this.tableOf(node)
      case 'code':
        if (DRAWN_FENCES.has(node.lang ?? '')) return this.taking({ kind: 'drawing' }, 5)
        return this.taking({ kind: 'code', text: node.value.split('\n').slice(0, CODE_LINES).join('\n') }, CODE_LINES)
      case 'math':
        return this.taking({ kind: 'code', text: node.value.slice(0, BLOCK_LETTERS) })
      case 'thematicBreak':
        return this.taking({ kind: 'rule' })
      case 'containerDirective':
        return this.containerOf(node.name, node.attributes ?? {}, node.children)
      case 'leafDirective': {
        const title = this.plain(node)
        if (isCardDirective(node.name)) return this.taking({ kind: 'card', card: node.name, title })
        return node.name === CONTENTS_DIRECTIVE ? [] : this.worded('text', this.wordsIn(node))
      }
      default:
        return []
    }
  }
}

export function openingOf(markdown: string): PageOpening {
  const { source, tree } = pageTree(withoutCitations(markdown))
  return new Opening(source).blocksOf(tree.children)
}
