import type { Node as PageNode, ResolvedPos } from '@tiptap/pm/model'
import { TextSelection, type EditorState } from '@tiptap/pm/state'
import type { BlockRun } from './block-selection'

const ITEMS = ['listItem', 'taskItem']

export const isItem = (node: PageNode): boolean => ITEMS.includes(node.type.name)
export const isLineOfItem = ($line: ResolvedPos): boolean => $line.depth > 1 && $line.index(-1) === 0 && isItem($line.node(-1))

/** The block a line stands for: the point or the to-do whose words it holds, or the line itself. */
export function blockOfLine($line: ResolvedPos): BlockRun {
  const depth = isLineOfItem($line) ? $line.depth - 1 : $line.depth
  return { from: $line.before(depth), to: $line.after(depth) }
}

export const caretOf = ({ selection }: Pick<EditorState, 'selection'>): ResolvedPos | null => (selection instanceof TextSelection ? selection.$cursor : null)
