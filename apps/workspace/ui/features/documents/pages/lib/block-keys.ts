import { Extension, type Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state'
import { CellSelection } from '@tiptap/pm/tables'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import { deleteRun, lineBelow, onSelectedRun, selectBlocks } from './block-moves'
import { BlockSelection, blocksInOrder, caretIn, runBetween, selectedRun, wholeBlocks, type BlockRun } from './block-selection'
import { isFoldedAway } from './open-toggles'
import { showBlock } from './page-view'

const chosen = (editor: Editor): BlockSelection | null => (editor.state.selection instanceof BlockSelection ? editor.state.selection : null)

const shownBlocks = (editor: Editor): BlockRun[] => blocksInOrder(editor.state.doc).filter(({ from }) => !isFoldedAway(editor.state, from))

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
  if (next) {
    selectBlocks(editor, next)
    showBlock(editor.view, next.from)
  }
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
  showBlock(editor.view, downwards ? (shownBlocks(editor).findLast(({ to: end }) => end <= run.to)?.from ?? run.from) : run.from)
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

function startLineBelow(view: EditorView, text = ''): boolean {
  const run = wholeBlocks(view.state)
  if (!run) return false
  const { tr } = view.state
  const at = lineBelow(tr, run)
  tr.setSelection(TextSelection.create(tr.doc, at))
  if (text) tr.insertText(text)
  view.dispatch(closeHistory(tr).scrollIntoView())
  return true
}

const writeInside = ({ editor }: { editor: Editor }): boolean => {
  const run = wholeBlocks(editor.state)
  const inside = run && caretIn(editor.state.doc, run, 'end')
  if (!(inside instanceof TextSelection) || editor.state.selection instanceof NodeSelection) return startLineBelow(editor.view)
  editor.view.dispatch(editor.state.tr.setSelection(inside).scrollIntoView())
  return true
}

function extendTo(view: EditorView, goal: BlockRun): void {
  const { doc, selection, tr } = view.state
  if (!(selection instanceof BlockSelection)) return
  const { anchor, head } = selection
  const $anchor = doc.resolve(anchor)
  const first = head > anchor ? { from: anchor, to: anchor + ($anchor.nodeAfter?.nodeSize ?? 0) } : { from: anchor - ($anchor.nodeBefore?.nodeSize ?? 0), to: anchor }
  const run = runBetween(doc, Math.min(first.from, goal.from), Math.max(first.to, goal.to))
  if (run) view.dispatch(tr.setSelection(goal.from >= first.from ? BlockSelection.at(doc, run.from, run.to) : BlockSelection.at(doc, run.to, run.from)))
}

/** Shift and a press on another block: everything from the block chosen first up to that one. */
export function extendAt(view: EditorView, x: number, y: number): boolean {
  const { doc, selection } = view.state
  const found = selection instanceof BlockSelection ? view.posAtCoords({ left: x, top: y }) : null
  if (!found) return false
  const isWhole = found.inside >= 0 && doc.nodeAt(found.inside)?.isAtom === true
  const goal = selectedRun({ doc, selection: isWhole ? NodeSelection.create(doc, found.inside) : TextSelection.near(doc.resolve(found.pos)) })
  if (goal) extendTo(view, goal)
  return goal !== null
}

export const extendToRun = (editor: Editor, run: BlockRun): boolean => {
  if (!chosen(editor)) return false
  extendTo(editor.view, run)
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
        handleTextInput: (view, _from, _to, text) => startLineBelow(view, text),
        handleDOMEvents: {
          compositionstart: (view) => {
            startLineBelow(view)
            return false
          },
          keydown: ({ state }, { key }) => key === 'Tab' && wholeBlocks(state) !== null,
          mousedown: (view, event) => {
            if (!event.shiftKey || event.button !== 0 || !extendAt(view, event.clientX, event.clientY)) return false
            event.preventDefault()
            return true
          },
        },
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
