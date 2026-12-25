import type { Editor, JSONContent, Range } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { Fragment, type Node as PageNode } from '@tiptap/pm/model'
import { turnIn } from './block-moves'
import { putInPlaceOfItem } from './line-joins'
import { blockOfLine, isLineOfItem } from './line-places'
import type { TurnInto } from './turn-into'

const EMPTY: JSONContent = { type: 'paragraph' }

export const BLOCK_GROUPS = ['text', 'layout', 'links', 'office'] as const
export type BlockGroup = (typeof BLOCK_GROUPS)[number]

export const BLOCK_IDS = {
  text: ['paragraph', 'heading1', 'heading2', 'heading3', 'bulletList', 'orderedList', 'taskList', 'toggle', 'quote'],
  layout: ['callout', 'divider', 'table', 'columns', 'columns3', 'contents', 'image', 'code'],
  links: ['subpage', 'link', 'citation', 'date', 'file', 'openPoints'],
  office: ['check', 'procedure', 'metrics', 'diagram', 'formula'],
} as const satisfies Record<BlockGroup, readonly string[]>
export type BlockId = (typeof BLOCK_IDS)[BlockGroup][number]

export type InsertAs = 'link' | 'card' | 'date'

export interface BlockHost {
  readonly projectId: string | null
  readonly template: (id: 'check' | 'procedure' | 'metrics' | 'diagram' | 'formula') => string
  readonly addSubpage: (range: Range) => void
  readonly pickImage: (range: Range) => void
  readonly pickFromList: (range: Range, as: InsertAs) => void
  readonly cite: (range: Range) => void
  readonly blocksFrom: (markdown: string) => JSONContent[]
}

const TURNS: Partial<Record<BlockId, TurnInto>> = {
  paragraph: 'paragraph',
  heading1: 'heading1',
  heading2: 'heading2',
  heading3: 'heading3',
  bulletList: 'bulletList',
  orderedList: 'orderedList',
  taskList: 'taskList',
  toggle: 'toggle',
  quote: 'quote',
  callout: 'callout',
  code: 'code',
}

const cell = (type: 'tableHeader' | 'tableCell'): JSONContent => ({ type, content: [EMPTY] })
const row = (type: 'tableHeader' | 'tableCell', width: number): JSONContent => ({ type: 'tableRow', content: Array.from({ length: width }, () => cell(type)) })
const TABLE: JSONContent = { type: 'table', content: [row('tableHeader', 3), row('tableCell', 3), row('tableCell', 3)] }
const columns = (count: number): JSONContent => ({ type: 'columns', content: Array.from({ length: count }, () => ({ type: 'column', content: [EMPTY] })) })

export function placeBlocks(editor: Editor, range: Range, blocks: JSONContent[], cursor: 'inside' | 'after' = 'inside'): void {
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .command(({ tr }) => {
      replaceLineWith(closeHistory(tr), blocks.map((block) => editor.schema.nodeFromJSON(block)), cursor)
      return true
    })
    .run()
}

export function replaceLineWith(tr: Transaction, nodes: PageNode[], cursor: 'inside' | 'after'): void {
  const start = putInPlaceOfLine(tr, nodes)
  const end = start + Fragment.from(nodes).size
  if (cursor === 'inside') {
    const inside = TextSelection.findFrom(tr.doc.resolve(start), 1, true)
    if (inside && inside.from < end) {
      tr.setSelection(inside).scrollIntoView()
      return
    }
  }
  const next = tr.doc.resolve(end).nodeAfter
  if (!next?.isTextblock) tr.insert(end, tr.doc.type.schema.nodes.paragraph?.create() ?? [])
  tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView()
}

export function putInPlaceOfLine(tr: Transaction, nodes: PageNode[]): number {
  const { $from } = tr.selection
  const isEmpty = $from.parent.content.size === 0
  if (isEmpty && isLineOfItem($from)) return putInPlaceOfItem(tr, $from.before(-1), nodes)
  const at = $from.index(-1)
  const content = Fragment.from(nodes)
  const start = isEmpty && $from.node(-1).canReplace(at, at + 1, content) ? $from.before() : $from.after()
  tr.replaceWith(start, $from.after(), content)
  return start
}

function turnLine(editor: Editor, range: Range, target: TurnInto): void {
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .command(({ tr }) => {
      turnIn(closeHistory(tr), blockOfLine(tr.selection.$from), target)
      return true
    })
    .scrollIntoView()
    .run()
}

export function runBlock(id: BlockId, editor: Editor, range: Range, host: BlockHost): void {
  const turn = TURNS[id]
  if (turn) return turnLine(editor, range, turn)
  switch (id) {
    case 'divider':
      return placeBlocks(editor, range, [{ type: 'horizontalRule' }], 'after')
    case 'table':
      return placeBlocks(editor, range, [TABLE])
    case 'columns':
      return placeBlocks(editor, range, [columns(2)])
    case 'columns3':
      return placeBlocks(editor, range, [columns(3)])
    case 'contents':
      return placeBlocks(editor, range, [{ type: 'contents' }], 'after')
    case 'openPoints':
      return placeBlocks(editor, range, [{ type: 'openPoints', attrs: { project: host.projectId ?? '', label: '' } }], 'after')
    case 'check':
    case 'procedure':
    case 'metrics':
      return placeBlocks(editor, range, [{ type: 'officeBlock', attrs: { kind: id, label: '', attributes: null }, content: host.blocksFrom(host.template(id)) }])
    case 'diagram':
      return placeBlocks(editor, range, [{ type: 'source', attrs: { value: `\`\`\`mermaid\n${host.template(id)}\n\`\`\`` } }], 'after')
    case 'formula':
      return placeBlocks(editor, range, [{ type: 'source', attrs: { value: `$$\n${host.template(id)}\n$$` } }], 'after')
    case 'subpage':
      return host.addSubpage(range)
    case 'image':
      return host.pickImage(range)
    case 'citation':
      return host.cite(range)
    case 'file':
      return host.pickFromList(range, 'card')
    case 'link':
    case 'date':
      return host.pickFromList(range, id)
  }
}

export interface OfferedAt {
  readonly inProject: boolean
  readonly insideColumns: boolean
  /** A cell of a table or the line of a toggle, which holds text and no other element. */
  readonly inLineOnly: boolean
}

const IN_A_LINE: ReadonlySet<BlockId> = new Set(['citation', 'link', 'date'])

export const blocksOffered = ({ inProject, insideColumns, inLineOnly }: OfferedAt): { group: BlockGroup; ids: BlockId[] }[] =>
  BLOCK_GROUPS.map((group) => ({
    group,
    ids: BLOCK_IDS[group].filter((id) => (!inLineOnly || IN_A_LINE.has(id)) && (id !== 'openPoints' || inProject) && (!insideColumns || (id !== 'columns' && id !== 'columns3'))),
  }))

const fold = (text: string): string => text.toLocaleLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')

export function matchesBlock(query: string, texts: readonly string[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const within = fold(texts.join(' ')).split(/[\s,„“”"]+/)
  return words.every((word) => within.some((known) => known.startsWith(word)))
}
