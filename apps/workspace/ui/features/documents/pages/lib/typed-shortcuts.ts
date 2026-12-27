import { Extension, InputRule } from '@tiptap/core'
import { Plugin, TextSelection, type Transaction } from '@tiptap/pm/state'
import { isInTable } from '@tiptap/pm/tables'
import { turnIn } from './block-moves'
import { blockOfLine, caretOf, isLineOfItem } from './line-places'
import { putInPlaceOfLine } from './page-blocks'
import type { TurnInto } from './turn-into'

type Attributes = Readonly<Record<string, unknown>>

interface Shortcut {
  readonly typed: RegExp
  readonly into: (match: RegExpMatchArray) => TurnInto | null
  readonly where: 'item' | 'item or heading' | 'line'
  readonly attributes?: (match: RegExpMatchArray) => Attributes
}

const HEADINGS = ['heading1', 'heading2', 'heading3'] as const

const SHORTCUTS: readonly Shortcut[] = [
  { typed: /^\s*[-+*]\s$/, into: () => 'bulletList', where: 'item or heading' },
  { typed: /^\s*\[([ xX]?)\]\s$/, into: () => 'taskList', where: 'item or heading', attributes: ([, box]) => ({ checked: /x/i.test(box ?? '') }) },
  { typed: /^\s*(\d+)[.)]\s$/, into: () => 'orderedList', where: 'item', attributes: ([, number]) => ({ start: Number(number) }) },
  { typed: /^\s*(#{1,3})\s$/, into: ([, signs]) => HEADINGS[(signs ?? '').length - 1] ?? null, where: 'item' },
  { typed: /^\s*>\s$/, into: () => 'toggle', where: 'item' },
  { typed: /^\s*["|]\s$/, into: () => 'quote', where: 'item' },
  { typed: /^```$/, into: () => 'code', where: 'line' },
]

function describe(tr: Transaction, { checked, start }: Attributes): void {
  const { $from } = tr.selection
  if ($from.depth < 3 || !isLineOfItem($from)) return
  if (checked !== undefined) tr.setNodeAttribute($from.before(-1), 'checked', checked)
  const isNew = $from.index(-2) === 0 && $from.node(-2).type.name === 'orderedList'
  if (start !== undefined && isNew) tr.setNodeAttribute($from.before(-2), 'start', start)
}

const ruleOf = ({ typed, into, where, attributes }: Shortcut): InputRule =>
  new InputRule({
    find: typed,
    handler: ({ state, range, match }) => {
      const $line = state.doc.resolve(range.from)
      const isMeant = where === 'line' || isLineOfItem($line) || (where === 'item or heading' && $line.parent.type.name === 'heading')
      const target = into(match)
      if (!isMeant || !target) return null
      const { tr } = state
      tr.delete(range.from, range.to)
      if (!turnIn(tr, blockOfLine(tr.doc.resolve(range.from)), target)) return null
      describe(tr, attributes?.(match) ?? {})
    },
  })

const PICTURE = /(?:^|\s)!\[([^\]]*)\]\((\S+?)(?:\s+["']([^"']*)["'])?\)$/

/** A picture stands on a line of its own, and what is typed or stood behind it goes on in a line below it. */
const pictureRule = new InputRule({
  find: PICTURE,
  handler: ({ state, range, match: [, alt = '', src = '', title = null] }) => {
    const $from = state.doc.resolve(range.from)
    const { image, paragraph, heading } = state.schema.nodes
    if (!image || !paragraph || isInTable(state) || ($from.parent.type !== paragraph && $from.parent.type !== heading)) return null
    const { tr } = state
    const picture = image.create({ src, alt, title })
    const behind = paragraph.create(null, $from.parent.content.cut(range.to - $from.start()))
    tr.delete(range.from, $from.end()).setSelection(TextSelection.create(tr.doc, range.from))
    const at = putInPlaceOfLine(tr, [picture, behind])
    tr.setSelection(TextSelection.create(tr.doc, at + picture.nodeSize + 1)).scrollIntoView()
  },
})

const KEPT_BLANK = '\u00a0'
const ONLY_BLANKS = /^\u00a0*$/

/** The signs of Markdown at the start of a line also turn the points of a list and headings, and blanks there stay as they are typed. */
export const TypedShortcuts = Extension.create({
  name: 'typedShortcuts',
  priority: 1050,
  addInputRules: () => [...SHORTCUTS.map(ruleOf), pictureRule],
  addProseMirrorPlugins: () => [
    new Plugin({
      props: {
        handleTextInput: ({ state, dispatch }, from, to, text) => {
          const $caret = caretOf(state)
          const isIndent = text === ' ' && $caret && !$caret.parent.type.spec.code && ONLY_BLANKS.test($caret.parent.textBetween(0, $caret.parentOffset, '\n', '\n'))
          if (!isIndent) return false
          const { tr } = state
          tr.insertText(KEPT_BLANK, from, to)
          dispatch(tr.setSelection(TextSelection.create(tr.doc, from + 1)).scrollIntoView())
          return true
        },
      },
    }),
  ],
})
