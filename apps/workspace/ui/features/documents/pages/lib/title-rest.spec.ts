import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { FROM_OTHERS } from './edit-origin'
import { pageExtensions } from './page-extensions'
import { pageContent, readPageSource } from './page-source'
import { writeAtStart } from './page-top'

let editor: Editor | undefined
afterEach(() => editor?.destroy())

function split(markdown: string, rest: string) {
  const titleRest = { onReturned: vi.fn(), onTakenAgain: vi.fn() }
  editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    content: pageContent(readPageSource(markdown)),
    extensions: pageExtensions({ placeholder: () => '', taskLabel: (text) => text, openBlockMenu: () => false, titleRest }),
  })
  writeAtStart(editor.view, rest)
  return { page: editor, ...titleRest }
}
const lines = ({ state }: Editor): string[] => state.doc.children.map(({ textContent }) => textContent)

describe('the words Enter takes out of the title', () => {
  it('go back to it on undo, and out again on redo', () => {
    const { page, onReturned, onTakenAgain } = split('Der Rohbau steht.\n', 'Haus B')
    page.commands.undo()
    expect(lines(page)).toEqual(['Der Rohbau steht.'])
    expect(onReturned.mock.calls).toEqual([['Haus B']])
    page.commands.redo()
    expect(lines(page)).toEqual(['Haus B', 'Der Rohbau steht.'])
    expect(onTakenAgain.mock.calls).toEqual([['Haus B']])
  })

  it('go back after more was typed and after a colleague wrote above them', () => {
    const { page, onReturned } = split('Der Rohbau steht.\n', 'Haus B')
    page.view.dispatch(page.state.tr.insertText('Fertig: '))
    const { schema } = page
    page.view.dispatch(page.state.tr.insert(0, schema.node('paragraph', null, schema.text('Von Ben'))).setMeta('addToHistory', false).setMeta(FROM_OTHERS, true))
    while (page.can().undo()) page.commands.undo()
    expect(lines(page)).toEqual(['Von Ben', 'Der Rohbau steht.'])
    expect(onReturned.mock.calls).toEqual([['Haus B']])
  })

  it('stay gone when somebody deletes them', () => {
    const { page, onReturned } = split('Der Rohbau steht.\n', 'Haus B')
    page.view.dispatch(page.state.tr.delete(0, page.state.doc.firstChild?.nodeSize ?? 0))
    expect(lines(page)).toEqual(['Der Rohbau steht.'])
    expect(onReturned).not.toHaveBeenCalled()
  })
})
