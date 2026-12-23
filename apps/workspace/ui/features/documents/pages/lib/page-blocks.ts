import type { Editor, JSONContent, Range } from '@tiptap/core'
import { TextSelection, type Transaction } from '@tiptap/pm/state'
import { Fragment, type Node as PageNode } from '@tiptap/pm/model'
import { turnBlockInto, type TurnInto } from './turn-into'

const EMPTY: JSONContent = { type: 'paragraph' }

export const BLOCK_GROUPS = ['text', 'layout', 'links', 'office'] as const
export type BlockGroup = (typeof BLOCK_GROUPS)[number]

export const BLOCK_IDS = {
  text: ['paragraph', 'heading1', 'heading2', 'heading3', 'bulletList', 'orderedList', 'taskList', 'toggle', 'quote'],
  layout: ['callout', 'divider', 'table', 'columns', 'columns3', 'contents', 'image', 'code'],
  links: ['subpage', 'link', 'date', 'file', 'openPoints'],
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
      replaceLineWith(tr, blocks.map((block) => editor.schema.nodeFromJSON(block)), cursor)
      return true
    })
    .run()
}

function replaceLineWith(tr: Transaction, nodes: PageNode[], cursor: 'inside' | 'after'): void {
  const { $from } = tr.selection
  const line = $from.parent
  const container = $from.node(-1)
  const at = $from.index(-1)
  const content = Fragment.from(nodes)
  const replaces = line.content.size === 0 && container.canReplace(at, at + 1, content)
  const start = replaces ? $from.before() : $from.after()
  tr.replaceWith(start, $from.after(), content)
  const end = start + content.size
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

function turnLine(editor: Editor, range: Range, target: TurnInto): void {
  editor
    .chain()
    .focus()
    .deleteRange(range)
    .command(({ tr }) => {
      const { $from } = tr.selection
      const nodes = turnBlockInto($from.parent.toJSON() as JSONContent, target).map((block) => editor.schema.nodeFromJSON(block))
      const container = $from.node(-1)
      const at = $from.index(-1)
      const content = Fragment.from(nodes)
      const offset = $from.parentOffset
      if (container.canReplace(at, at + 1, content)) {
        const start = $from.before()
        tr.replaceWith(start, $from.after(), content)
        const first = TextSelection.findFrom(tr.doc.resolve(start), 1, true)
        if (first) tr.setSelection(TextSelection.create(tr.doc, Math.min(first.from + offset, first.$from.end())))
      } else replaceLineWith(tr, nodes, 'inside')
      return true
    })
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
    case 'file':
      return host.pickFromList(range, 'card')
    case 'link':
    case 'date':
      return host.pickFromList(range, id)
  }
}

export const blocksOffered = (inProject: boolean, insideColumns: boolean): { group: BlockGroup; ids: BlockId[] }[] =>
  BLOCK_GROUPS.map((group) => ({
    group,
    ids: BLOCK_IDS[group].filter((id) => (id !== 'openPoints' || inProject) && (!insideColumns || (id !== 'columns' && id !== 'columns3'))),
  }))

const fold = (text: string): string => text.toLocaleLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '')

export function matchesBlock(query: string, texts: readonly string[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const within = fold(texts.join(' ')).split(/[\s,„“”"]+/)
  return words.every((word) => within.some((known) => known.startsWith(word)))
}
