import { afterEach, describe, expect, it } from 'vitest'
import { closeEditedPages, writePage } from './typing.fixtures'

afterEach(closeEditedPages)

const TABLE = '| A | B |\n| --- | --- |\n| eins | zwei |'
const CHECK = `:::check\n${TABLE}\n:::`

describe('arrow keys', () => {
  it('leave a table that ends the page for a line below it', () => {
    for (const cell of ['eins', 'zwei']) {
      const page = writePage(`Davor\n\n${TABLE}`)
      page.caretAt(cell, 'end')
      page.press('ArrowDown')
      page.type('Danach')
      expect(page.written()).toBe(writePage(`Davor\n\n${TABLE}\n\nDanach`).written())
    }
  })

  it('add no line where the table goes on, or something stands below it', () => {
    const page = writePage(`${TABLE}\n\nDanach`)
    const before = page.written()
    for (const cell of ['A', 'eins']) {
      page.caretAt(cell, 'end')
      page.press('ArrowDown')
    }
    expect(page.written()).toBe(before)
  })

  it('go into a check from every side', () => {
    for (const [text, edge, key, caret] of [
      ['Davor', 'end', 'ArrowDown', '|A'],
      ['Davor', 'end', 'ArrowRight', '|A'],
      ['Danach', 'start', 'ArrowUp', 'zwei|'],
      ['Danach', 'start', 'ArrowLeft', 'zwei|'],
    ] as const) {
      const page = writePage(`Davor\n\n${CHECK}\n\nDanach`)
      page.caretAt(text, edge)
      page.press(key)
      expect(page.caret()).toBe(caret)
    }
  })
})
