import { Extension, InputRule, type Editor } from '@tiptap/core'
import { Fragment, type Node as PageNode } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { duplicateRun, moveRun, onSelectedRun } from './block-moves'
import { toggleLevel } from './page-elements'
import { stepCell } from './table-moves'

const TOGGLE_TYPED = /^\s*>\s$/

const onRun = (act: Parameters<typeof onSelectedRun>[0]) => ({ editor }: { editor: Editor }): boolean => onSelectedRun(act)(editor)

function leaveSummary({ editor }: { editor: Editor }): boolean {
  return editor.commands.command(({ tr, dispatch }) => {
    const { $from, empty } = tr.selection
    if (!empty || $from.parent.type.name !== 'toggleSummary') return false
    if (!dispatch) return true
    const rest = $from.parent.content.cut($from.parentOffset)
    const after = $from.after()
    const paragraph = tr.doc.type.schema.nodes.paragraph
    if (!paragraph) return false
    const next = tr.doc.resolve(after).nodeAfter
    if (rest.size === 0 && next?.type === paragraph && next.content.size === 0) {
      tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView()
      return true
    }
    tr.insert(after, paragraph.create(null, rest)).delete($from.pos, $from.end())
    tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(after, -1) + 1)).scrollIntoView()
    return true
  })
}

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
    Tab: ({ editor }) => stepCell(editor, 1),
    'Shift-Tab': ({ editor }) => stepCell(editor, -1),
    Enter: leaveSummary,
    Backspace: unwrapAtStart,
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
