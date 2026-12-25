import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { pageExtensions } from './page-extensions'
import { pageContent, readPageSource } from './page-source'
import { leavesTop, writeAtStart } from './page-top'

let editor: Editor
afterEach(() => editor.destroy())

const open = (markdown: string): void => {
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    content: pageContent(readPageSource(markdown)),
    extensions: pageExtensions({ placeholder: () => '', taskLabel: (text) => text, openBlockMenu: () => false }),
  })
}

describe('writeAtStart', () => {
  it('has the keyboard at once, so the next letter lands in the text', () => {
    open('Der Rohbau steht.\n')
    writeAtStart(editor.view, '')
    expect(document.activeElement).toBe(editor.view.dom)
    editor.view.dispatch(editor.state.tr.insertText('Ja. '))
    expect(editor.state.doc.textContent).toBe('Ja. Der Rohbau steht.')
  })

  it('starts the text with the words carried over from the title', () => {
    open('# Stand\n')
    writeAtStart(editor.view, 'Die Attika bleibt.')
    expect(editor.state.doc.children.map((block) => [block.type.name, block.textContent])).toEqual([
      ['paragraph', 'Die Attika bleibt.'],
      ['heading', 'Stand'],
    ])
    expect(editor.state.selection.from).toBe(1)
  })

  it('goes on behind the words when they were typed ahead', () => {
    open('\n')
    writeAtStart(editor.view, 'Die Attika', 'after')
    editor.view.dispatch(editor.state.tr.insertText(' bleibt.'))
    expect(editor.state.doc.textContent).toBe('Die Attika bleibt.')
  })

  it.each([
    ['Anwesend: alle\nThema: Dach', ['Anwesend: alle', 'Thema: Dach und']],
    ['Anwesend: alle\n\nThema: Dach', ['Anwesend: alle', 'Thema: Dach und']],
    ['Anwesend: alle\n', ['Anwesend: alle', ' und']],
  ])('keeps the lines that were typed ahead apart, and goes on in the last: %j', (carried, lines) => {
    open('# Stand\n')
    writeAtStart(editor.view, carried, 'after')
    editor.view.dispatch(editor.state.tr.insertText(' und'))
    expect(editor.state.doc.children.map(({ textContent }) => textContent)).toEqual([...lines, 'Stand'])
    editor.commands.undo()
    editor.commands.undo()
    expect(editor.state.doc.children.map(({ textContent }) => textContent)).toEqual(['Stand'])
  })
})

describe('leavesTop', () => {
  const press = (key: string, held: KeyboardEventInit = {}): boolean => leavesTop(editor.view, new KeyboardEvent('keydown', { key, ...held }))

  it('leads to the title from the start of the text, and from nowhere else in it', () => {
    open('Der Rohbau steht.\n\nDanach')
    editor.commands.setTextSelection(1)
    expect([press('ArrowLeft'), press('Backspace')]).toEqual([true, true])
    expect([press('ArrowLeft', { shiftKey: true }), press('Backspace', { metaKey: true }), press('ArrowRight')]).toEqual([false, false, false])
    editor.commands.setTextSelection(2)
    expect([press('ArrowLeft'), press('Backspace')]).toEqual([false, false])
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize + 1)
    expect([press('ArrowLeft'), press('Backspace')]).toEqual([false, false])
    expect(editor.state.doc.childCount).toBe(2)
  })

  it('takes an empty first line away on Backspace, but never the only one', () => {
    open('Danach')
    editor.commands.insertContentAt(0, { type: 'paragraph' })
    editor.commands.setTextSelection(1)
    expect(press('Backspace')).toBe(true)
    expect(editor.state.doc.children.map((block) => block.textContent)).toEqual(['Danach'])
    editor.commands.undo()
    expect(editor.state.doc.childCount).toBe(2)
    editor.destroy()
    open('')
    expect(press('Backspace')).toBe(true)
    expect(editor.state.doc.childCount).toBe(1)
  })

  it('leaves Backspace to a heading and a list, which first become plain text', () => {
    for (const text of ['## Stand', '- Stand']) {
      open(text)
      editor.commands.setTextSelection(TextSelection.atStart(editor.state.doc).from)
      expect([press('Backspace'), press('ArrowLeft')]).toEqual([false, true])
      editor.destroy()
    }
    open('')
  })
})
