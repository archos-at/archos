import { afterEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { pageExtensions } from './page-extensions'
import { pageContent, readPageSource } from './page-source'
import { writeAtStart } from './page-top'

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
})
