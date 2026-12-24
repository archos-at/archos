import { TextSelection } from '@tiptap/pm/state'
import { afterEach, describe, expect, it } from 'vitest'
import { closeEditedPages, contentOf, editPage, type EditedPage } from '../page-editing.fixtures'
import { theirsTakenIn } from '../page-merge'
import { mergedPage } from './blocks'
import { Dice, Writer, editedBy, settledPage, writtenOf } from './random-pages.fixtures'

const othersWrite = ({ editor }: EditedPage, base: string, theirs: string): void => {
  const [before, now] = [base, theirs].map((markdown) => editor.schema.nodeFromJSON(contentOf(markdown))) as [ReturnType<typeof editor.schema.nodeFromJSON>, ReturnType<typeof editor.schema.nodeFromJSON>]
  const changes = theirsTakenIn(editor.state, before, now)
  if (changes) editor.view.dispatch(changes)
}
const type = ({ editor }: EditedPage, text: string): void => editor.view.dispatch(editor.state.tr.insertText(text))

afterEach(closeEditedPages)

describe('writing in a block somebody else changes', () => {
  it.each([
    ['a paragraph', 'Der Bau beginnt', 'Der Bau beginnt im Mai', 'beginnt', 'Der Bau beginnt früh| im Mai', 'Der Bau beginnt früh im Mai'],
    ['a heading', '# Der Bau', '# Der ganze Bau', 'Bau', 'Der ganze Bau früh|', '# Der ganze Bau früh'],
    ['an item', '- eins\n- zwei', '- eins neu\n- zwei', 'zwei', 'zwei früh|', '- eins neu\n- zwei früh'],
    ['a cell', '| A | B |\n| - | - |\n| eins | zwei |', '| A | B |\n| - | - |\n| eins neu | zwei |\n| x | y |', 'zwei', 'zwei früh|', '| A | B |\n| - | - |\n| eins neu | zwei früh |\n| x | y |'],
    ['a callout', ':::callout{tone="note"}\nFrist\n:::', ':::callout{tone="tip"}\nDie Frist\n:::', 'Frist', 'Die Frist früh|', ':::callout{tone="tip"}\nDie Frist früh\n:::'],
    ['a word they put another for', 'Das alte Dach', 'Das neue Dach', 'alte', 'Das neue früh| Dach', 'Das neue früh Dach'],
    ['a line they cut in two', 'Oben das. Unten jenes', 'Oben das.\n\nUnten jenes', 'jenes', 'Unten jenes früh|', 'Oben das.\n\nUnten jenes früh'],
    ['a line they drew into a list', 'Dach und Wand\n\nKran', '- Dach und Wand\n\nKran', 'Wand', 'Dach und Wand früh|', '- Dach und Wand früh\n\nKran'],
  ])('%s: the caret stays behind its word, and the next words stand there', (_, base, theirs, word, caret, expected) => {
    const page = editPage(base)
    page.caretAt(word, 'end')
    othersWrite(page, base, theirs)
    type(page, ' früh')
    expect(page.caret()).toBe(caret)
    expect(page.written()).toBe(expected)
  })

  it('leaves a blank just typed in front of the caret', () => {
    const page = editPage('Dach')
    page.caretAt('Dach', 'end')
    type(page, ' ')
    othersWrite(page, 'Dach', 'Dach Kran')
    type(page, 'neu')
    expect(page.written().split(' ').toSorted()).toEqual(['Dach', 'Kran', 'neu'])
  })

  it('keeps a selected passage selected', () => {
    const page = editPage('Der Bau beginnt im Mai')
    const from = 1 + 'Der '.length
    page.editor.commands.setTextSelection({ from, to: from + 'Bau beginnt'.length })
    othersWrite(page, 'Der Bau beginnt im Mai', 'Ganz oben\n\nDer große Bau beginnt im Mai')
    const { doc, selection } = page.editor.state
    expect(selection).toBeInstanceOf(TextSelection)
    expect(doc.textBetween(selection.from, selection.to)).toBe('Bau beginnt')
  })

  it('undoes only what the person wrote', () => {
    const page = editPage('- eins\n- zwei')
    page.caretAt('zwei', 'end')
    type(page, ' meins')
    othersWrite(page, '- eins\n- zwei', '- eins ihres\n- zwei\n- drei')
    page.editor.commands.undo()
    expect(page.written()).toBe('- eins ihres\n- zwei\n- drei')
    page.editor.commands.redo()
    expect(page.written()).toBe('- eins ihres\n- zwei meins\n- drei')
  })
})

describe('taking in any change', () => {
  it.each(Array.from({ length: 6 }, (_, index) => index))('ends in the merged page with the caret behind the same word (%i)', (first) => {
    for (let seed = 9_000 + first * 50; seed < 9_050 + first * 50; seed += 1) {
      const dice = new Dice(seed)
      const base = settledPage(new Writer('x', dice).page())
      const [mine, theirs] = [editedBy('a', base, dice, 1 + dice.upTo(3)), editedBy('b', base, dice, 1 + dice.upTo(3))]
      const page = editPage(writtenOf(mine.page))
      const { schema } = page.editor
      const [before, now] = [base, theirs.page].map((shown) => schema.nodeFromJSON(shown.toJSON())) as [ReturnType<typeof schema.nodeFromJSON>, ReturnType<typeof schema.nodeFromJSON>]
      const wanted = mergedPage(before, page.editor.state.doc, now)
      const words = [...writtenOf(mine.page).matchAll(/a[a-z]{4}\d+/g)].map(([word]) => word).filter((word) => wanted.textContent.includes(word) && page.editor.state.doc.textContent.includes(word))
      const word = words.length > 0 ? dice.of(words) : null
      if (word) page.caretAt(word, 'end')
      const changes = theirsTakenIn(page.editor.state, before, now)
      const story = `seed ${seed}: mine ${mine.did.join(', ')}; theirs ${theirs.did.join(', ')}`
      expect(changes?.doc.eq(wanted) ?? wanted.eq(page.editor.state.doc), story).toBe(true)
      if (word && changes) expect(changes.selection.$from.parent.textBetween(0, changes.selection.$from.parentOffset, '', ' ').endsWith(word), story).toBe(true)
      closeEditedPages()
    }
  })
})
