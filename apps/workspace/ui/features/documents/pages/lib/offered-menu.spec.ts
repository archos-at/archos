import { afterEach, describe, expect, it } from 'vitest'
import { addLineBelow } from './block-moves'
import { selectedRun } from './block-selection'
import { withdrawMenu } from './offered-menu'
import { closeEditedPages, editPage, type EditedPage } from './page-editing.fixtures'

afterEach(closeEditedPages)

function added(markdown: string, text: string): EditedPage {
  const page = editPage(markdown)
  page.caretAt(text)
  const run = selectedRun(page.editor.state)
  if (run) addLineBelow(page.editor, run.from)
  return page
}

describe('the sign a button writes to open a menu', () => {
  it('stands in a line of its own with the caret behind it', () => {
    const page = added('Eins\n\nZwei', 'Eins')
    expect(page.shape()).toEqual(['paragraph:Eins', 'paragraph:/', 'paragraph:Zwei'])
    expect(page.caret()).toBe('/|')
  })

  it('goes with the menu, and the line stays while the caret is in it', () => {
    const page = added('Eins\n\nZwei', 'Eins')
    withdrawMenu(page.editor)
    expect(page.shape()).toEqual(['paragraph:Eins', 'paragraph:', 'paragraph:Zwei'])
    expect(page.caret()).toBe('|')
  })

  it.each([
    ['Eins\n\nZwei', 'Eins', ['paragraph:Eins', 'paragraph:Zwei']],
    ['- Eins\n- Zwei', 'Eins', ['bulletList[listItem[paragraph:Eins], listItem[paragraph:Zwei]]']],
  ])('takes the line along when the caret went elsewhere: %j', (markdown, text, shape) => {
    const page = added(markdown, text)
    page.caretAt('Zwei')
    withdrawMenu(page.editor)
    expect(page.shape()).toEqual(shape)
    expect(page.caret()).toBe('|Zwei')
  })

  it('stays once a person has written on, or wrote it themselves', () => {
    const page = added('Eins\n\nZwei', 'Eins')
    page.editor.commands.insertContent('zitat')
    withdrawMenu(page.editor)
    expect(page.shape()[1]).toBe('paragraph:/zitat')

    const typed = editPage('Eins /')
    withdrawMenu(typed.editor)
    expect(typed.written()).toBe('Eins /')
  })

  it('does not come back with undo', () => {
    const page = added('Eins\n\nZwei', 'Eins')
    withdrawMenu(page.editor)
    page.editor.commands.undo()
    expect(page.written()).toBe('Eins\n\nZwei')
  })
})
