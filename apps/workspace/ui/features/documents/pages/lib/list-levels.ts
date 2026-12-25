import type { Editor } from '@tiptap/core'
import { isItem } from './line-places'

export type LevelStep = 'in' | 'out'

const itemsAround = ({ state }: Editor): readonly string[] => {
  const { $from } = state.selection
  return Array.from({ length: $from.depth }, (_, above) => $from.node($from.depth - above))
    .filter(isItem)
    .map(({ type }) => type.name)
}

/** The ways the entry of a list at the caret can go: under the one above it, or up to the list around its own. None outside a list. */
export function levelSteps(editor: Editor): Readonly<Record<LevelStep, boolean>> | null {
  const [item, ...around] = itemsAround(editor)
  return item === undefined ? null : { in: editor.can().sinkListItem(item), out: around.length > 0 }
}

export function stepLevel(editor: Editor, step: LevelStep): boolean {
  const [item] = itemsAround(editor)
  if (item === undefined) return false
  return step === 'in' ? editor.commands.sinkListItem(item) : editor.commands.liftListItem(item)
}
