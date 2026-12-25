import type { Node as PageNode } from '@tiptap/pm/model'
import { blocksOf, holdsBlocks, isList, type BlockRun } from './block-selection'
import type { BlockId } from './page-blocks'
import { TURN_INTO, isAlready } from './turn-into'

export type BlockName = BlockId | 'item' | 'columnsBlock' | 'several'

const NAME_OF: Readonly<Record<string, BlockName>> = {
  listItem: 'item',
  taskItem: 'item',
  columns: 'columnsBlock',
  table: 'table',
  horizontalRule: 'divider',
  image: 'image',
  contents: 'contents',
  openPoints: 'openPoints',
  pageCard: 'subpage',
  fileCard: 'file',
}
const OFFICE_BLOCKS: readonly BlockId[] = ['check', 'procedure', 'metrics']

function nameOf(node: PageNode): BlockName | null {
  const { type, attrs } = node
  if (type.name === 'officeBlock') return OFFICE_BLOCKS.find((kind) => kind === attrs.kind) ?? null
  if (type.name === 'source') return String(attrs.value).startsWith('$$') ? 'formula' : 'diagram'
  return NAME_OF[type.name] ?? TURN_INTO.find((kind) => isAlready({ type: type.name, attrs }, kind)) ?? null
}

const isWholeList = (doc: PageNode, { from, to }: BlockRun): boolean => {
  const { parent } = doc.resolve(from)
  return isList(parent) && parent.content.size === to - from
}

/** What the chosen blocks are called, by the word the page's other menus use. */
export function nameOfRun(doc: PageNode, run: BlockRun): BlockName | null {
  if (isWholeList(doc, run)) return nameOf(doc.resolve(run.from).parent)
  const blocks = blocksOf(doc, run)
  return blocks.length === 1 && blocks[0] ? nameOf(blocks[0]) : 'several'
}

/** The next larger block the chosen ones stand in. */
export function runAround(doc: PageNode, run: BlockRun): BlockRun | null {
  const $from = doc.resolve(run.from)
  for (let depth = isWholeList(doc, run) ? $from.depth - 1 : $from.depth; depth > 0; depth -= 1) if (holdsBlocks($from.node(depth - 1))) return { from: $from.before(depth), to: $from.after(depth) }
  return null
}
