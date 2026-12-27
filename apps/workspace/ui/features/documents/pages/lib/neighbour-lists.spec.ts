import { afterEach, describe, expect, it } from 'vitest'
import { FROM_OTHERS } from './edit-origin'
import { closeEditedPages, writePage } from './typing.fixtures'

afterEach(closeEditedPages)

describe('two lists of one kind', () => {
  it('become one when the number of a line between them is typed again', () => {
    const page = writePage('1. Alpha\n2. Beta\n3. Gamma\n4. Delta')
    page.caretAt('Beta')
    page.press('Backspace')
    expect(page.shape()).toHaveLength(3)
    page.type('2. ')
    expect(page.written()).toBe('1. Alpha\n2. Beta\n3. Gamma\n4. Delta')
    expect(page.caret()).toBe('|Beta')
  })

  it('become one when the line between them goes', () => {
    for (const sign of ['-', '1.', '- [ ]']) {
      const page = writePage(`${sign} Alpha\n\nx\n\n${sign} Beta`)
      page.caretAt('x')
      page.editor.commands.deleteRange({ from: page.placeOf('x'), to: page.placeOf('x') + 3 })
      expect(page.editor.state.doc.childCount).toBe(1)
      page.undo()
      expect(page.editor.state.doc.childCount).toBe(3)
    }
  })

  it('stay two where they stood so before anybody wrote, or where a colleague put them', () => {
    const page = writePage('- Alpha\n\n* Beta\n\nEnde')
    page.caretAt('Ende', 'end')
    page.type('!')
    page.caretAt('Alpha', 'end')
    page.type('!')
    expect(page.shape().slice(0, 2)).toEqual(['bulletList[listItem[paragraph:Alpha!]]', 'bulletList[listItem[paragraph:Beta]]'])
    const { state, view } = page.editor
    view.dispatch(state.tr.insert(0, state.doc.child(0)).setMeta(FROM_OTHERS, true))
    expect(page.editor.state.doc.childCount).toBe(4)
  })
})
