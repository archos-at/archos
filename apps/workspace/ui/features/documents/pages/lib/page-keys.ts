import { Extension, InputRule, type Editor } from '@tiptap/core'
import { Fragment, type Node as PageNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { toggleLevel } from '@/lib/text/page-directives'
import { backAcross, deleteAcross, leftAcross } from './block-edges'
import { duplicateRun, moveRun, onSelectedRun } from './block-moves'
import { enterCitation } from './citation-place'
import { breakLineInCell, stepCell } from './table-moves'
import { indentCode } from './text-tabs'
import { leaveTitle } from './toggle-keys'

const TOGGLE_TYPED = /^\s*>\s$/

const onRun = (act: Parameters<typeof onSelectedRun>[0]) => ({ editor }: { editor: Editor }): boolean => onSelectedRun(act)(editor)

function unwrapAtStart({ editor }: { editor: Editor }): boolean {
  return editor.commands.command(({ tr, dispatch }) => {
    const { $from, empty } = tr.selection
    if (!empty || $from.parentOffset > 0 || $from.depth < 2) return false
    const holder = $from.node(-1)
    if ($from.index(-1) !== 0 || !['callout', 'toggle'].includes(holder.type.name)) return false
    const { paragraph, heading } = tr.doc.type.schema.nodes
    if (!paragraph || !heading) return false
    const level = toggleLevel(holder.attrs.level)
    const lineOf = (summary: PageNode): PageNode => (level ? heading.create({ level }, summary.content) : paragraph.create(null, summary.content))
    const blocks = holder.children.map((child) => (child.type.name === 'toggleSummary' ? lineOf(child) : child))
    const at = $from.before(-1)
    if (!$from.node(-2).canReplace($from.index(-2), $from.index(-2) + 1, Fragment.from(blocks))) return false
    if (dispatch) tr.replaceWith(at, $from.after(-1), blocks).setSelection(TextSelection.create(tr.doc, at + 1))
    return true
  })
}

export const PageKeys = Extension.create({
  name: 'pageKeys',
  priority: 1000,
  addKeyboardShortcuts: () => ({
    'Mod-Shift-ArrowUp': onRun((editor, run) => moveRun(editor, run, -1)),
    'Mod-Shift-ArrowDown': onRun((editor, run) => moveRun(editor, run, 1)),
    'Mod-d': onRun(duplicateRun),
    Tab: ({ editor }) => stepCell(editor, 1) || indentCode(editor, 1),
    'Shift-Tab': ({ editor }) => stepCell(editor, -1) || indentCode(editor, -1),
    Enter: ({ editor }) => enterCitation(editor) || leaveTitle({ editor }) || breakLineInCell(editor),
    Backspace: ({ editor }) => unwrapAtStart({ editor }) || backAcross({ editor }),
    Delete: deleteAcross,
    ArrowLeft: leftAcross,
  }),
  addInputRules() {
    return [
      new InputRule({
        find: TOGGLE_TYPED,
        handler: ({ state, range }) => {
          const $from = state.doc.resolve(range.from)
          const { toggle, toggleSummary, paragraph, heading } = state.schema.nodes
          const line = $from.parent
          if (!toggle || !toggleSummary || !paragraph || (line.type !== paragraph && line.type !== heading)) return null
          const at = $from.index(-1)
          const text = line.content.cut(range.to - $from.start())
          const block = toggle.create({ level: toggleLevel(line.attrs.level) }, [toggleSummary.create(null, text), paragraph.create()])
          if (!$from.node(-1).canReplaceWith(at, at + 1, toggle)) return null
          state.tr.replaceWith($from.before(), $from.after(), block)
          state.tr.setSelection(TextSelection.create(state.tr.doc, $from.before() + 2))
        },
      }),
    ]
  },
})
