import { afterEach, describe, expect, it } from 'vitest'
import { levelSteps, stepLevel } from './list-levels'
import { closeEditedPages, editPage } from './page-editing.fixtures'

afterEach(closeEditedPages)

describe('the level of an entry in a list', () => {
  it.each([
    ['- Eins\n- Zwei', '- Eins\n  - Zwei'],
    ['- [ ] Eins\n- [ ] Zwei', '- [ ] Eins\n  - [ ] Zwei'],
    ['1. Eins\n2. Zwei', '1. Eins\n   1. Zwei'],
  ])('goes under the entry above and back out: %j', (flat, nested) => {
    const page = editPage(flat)
    page.caretAt('Zwei')
    expect(levelSteps(page.editor)).toEqual({ in: true, out: false })
    stepLevel(page.editor, 'in')
    expect(page.written()).toBe(nested)
    expect(levelSteps(page.editor)).toEqual({ in: false, out: true })
    stepLevel(page.editor, 'out')
    expect(page.written()).toBe(flat)
  })

  it('cannot change for the first entry, and is nothing outside a list', () => {
    const page = editPage('Text\n\n- Eins\n- Zwei')
    page.caretAt('Eins')
    expect(levelSteps(page.editor)).toEqual({ in: false, out: false })
    page.caretAt('Text')
    expect(levelSteps(page.editor)).toBeNull()
    expect(stepLevel(page.editor, 'in')).toBe(false)
  })
})
