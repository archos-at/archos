import { Extension, type Editor } from '@tiptap/core'
import { NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { deleteRun, onSelectedRun, selectBlocks } from './block-moves'
import { BlockSelection, blocksInOrder, caretIn, runBetween, type BlockRun } from './block-selection'

const isShown = (view: EditorView, { from }: BlockRun): boolean => {
  const element = view.nodeDOM(from)
  return !(element instanceof HTMLElement) || element.closest('[data-folded] [data-foldable]') === null
}

const chosen = (editor: Editor): BlockSelection | null => (editor.state.selection instanceof BlockSelection ? editor.state.selection : null)

const shownBlocks = (editor: Editor): BlockRun[] => blocksInOrder(editor.state.doc).filter((block) => isShown(editor.view, block))

function neighbourOf(editor: Editor, run: BlockRun, by: -1 | 1): BlockRun | null {
  const order = shownBlocks(editor)
  return (by === 1 ? order.find(({ from }) => from >= run.to) : order.findLast(({ from }) => from < run.from)) ?? null
}

const step = (by: -1 | 1) => ({ editor }: { editor: Editor }): boolean => {
  const selection = chosen(editor)
  if (!selection) return false
  const { from, to } = selection
  const edge = shownBlocks(editor).filter((block) => block.from >= from && block.to <= to)
  const next = neighbourOf(editor, selection, by) ?? edge.at(by === 1 ? -1 : 0)
  if (next) selectBlocks(editor, next)
  return true
}

const extend = (by: -1 | 1) => ({ editor }: { editor: Editor }): boolean => {
  const selection = chosen(editor)
  if (!selection) return false
  const { doc, tr } = editor.state
  const { anchor, head, from, to } = selection
  const single = doc.nodeAt(from)?.nodeSize === to - from
  const growing = single || head > anchor === (by === 1)
  let run: BlockRun | null
  if (growing) {
    const next = neighbourOf(editor, selection, by)
    run = next && runBetween(doc, Math.min(from, next.from), Math.max(to, next.to))
  } else {
    const $head = doc.resolve(head)
    const shed = by === 1 ? $head.nodeAfter : $head.nodeBefore
    const size = shed?.nodeSize ?? 0
    run = by === 1 ? { from: from + size, to } : { from, to: to - size }
  }
  if (!run) return true
  const downwards = growing ? by === 1 : by === -1
  editor.view.dispatch(tr.setSelection(downwards ? BlockSelection.at(doc, run.from, run.to) : BlockSelection.at(doc, run.to, run.from)))
  return true
}

const selectCurrent = ({ editor }: { editor: Editor }): boolean => {
  const { selection } = editor.state
  if (selection instanceof BlockSelection) {
    editor.view.dispatch(editor.state.tr.setSelection(caretIn(editor.state.doc, selection, 'end')))
    return true
  }
  return onSelectedRun((current, run) => {
    selectBlocks(current, run)
    return true
  })(editor)
}

const writeInside = ({ editor }: { editor: Editor }): boolean => {
  const selection = chosen(editor)
  if (!selection) return false
  editor.view.dispatch(editor.state.tr.setSelection(caretIn(editor.state.doc, selection, 'end')).scrollIntoView())
  return true
}

const remove = ({ editor }: { editor: Editor }): boolean => chosen(editor) !== null && onSelectedRun(deleteRun)(editor)

const selectMore = ({ editor }: { editor: Editor }): boolean => {
  const { doc, selection, tr } = editor.state
  const { $from, $to } = selection
  const line = $from.parent.isTextblock && $from.sameParent($to) && !(selection instanceof CellSelection)
  const filled = $from.parentOffset === 0 && $to.parentOffset === $to.parent.content.size
  if (line && !filled && !(selection instanceof NodeSelection)) editor.view.dispatch(tr.setSelection(TextSelection.create(doc, $from.start(), $from.end())))
  else editor.view.dispatch(tr.setSelection(BlockSelection.at(doc, 0, doc.content.size)))
  return true
}

export const BlockKeys = Extension.create<{ openMenu: () => boolean }>({
  name: 'blockKeys',
  priority: 1100,
  addOptions: () => ({ openMenu: () => false }),
  addKeyboardShortcuts() {
    const { openMenu } = this.options
    const menu = ({ editor }: { editor: Editor }): boolean => chosen(editor) !== null && openMenu()
    const menuOfCurrent = ({ editor }: { editor: Editor }): boolean => {
      if (!chosen(editor)) selectCurrent({ editor })
      return openMenu()
    }
    return {
      Escape: selectCurrent,
      'Mod-a': selectMore,
      Enter: writeInside,
      ArrowUp: step(-1),
      ArrowDown: step(1),
      'Shift-ArrowUp': extend(-1),
      'Shift-ArrowDown': extend(1),
      Backspace: remove,
      Delete: remove,
      'Mod-/': menuOfCurrent,
      'Shift-F10': menu,
      ContextMenu: menu,
    }
  },
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleTextInput: ({ state }) => state.selection instanceof BlockSelection,
        decorations: ({ doc, selection }) => {
          if (!(selection instanceof BlockSelection)) return null
          const marks: Decoration[] = []
          selection.$from.parent.forEach((node, offset) => {
            const from = selection.$from.start() + offset
            if (from >= selection.from && from < selection.to) marks.push(Decoration.node(from, from + node.nodeSize, { class: 'page-block-selected' }))
          })
          return DecorationSet.create(doc, marks)
        },
      },
    }),
  ],
})
