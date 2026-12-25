import { afterEach, describe, expect, it } from 'vitest'
import { SIGNS } from './typed-marks'
import { closeEditedPages, writePage } from './typing.fixtures'

afterEach(closeEditedPages)

function written(text: string): string {
  const page = writePage('')
  page.type(text)
  return page.marked()
}

describe('signs typed around a word', () => {
  it('stay signs where they stand between numbers and blanks', () => {
    for (const text of ['Raum 3 * 4 * 2,5 m', 'A_1 _ B_2', 'A_1_B und C_2_D', '3*4*2,5 m', '2 ** 3 ** 4', 'a ~~ b ~~ c', 'x __ y __ z', 'x * 4*', 'x *4 *', 'Datei_name_neu']) expect(written(text)).toBe(text)
  })

  it('mark the word they open right before and close right behind', () => {
    expect(written('Der *Rohbau* steht')).toBe('Der <i>Rohbau</> steht')
    expect(written('Der _Rohbau_ steht')).toBe('Der <i>Rohbau</> steht')
    expect(written('Der **neue Rohbau** steht')).toBe('Der <b>neue Rohbau</> steht')
    expect(written('Der __neue Rohbau__ steht')).toBe('Der <b>neue Rohbau</> steht')
    expect(written('~~Entfällt~~ doch nicht')).toBe('<s>Entfällt</> doch nicht')
    expect(written('(*Rohbau*) und „**Dach**“')).toBe('(<i>Rohbau</>) und „<b>Dach</>“')
    expect(written('*Maße 3 * 4 m*')).toBe('<i>Maße 3 * 4 m</>')
  })

  it('are given back by one undo', () => {
    const page = writePage('')
    page.type('Der **Rohbau**')
    page.undo()
    expect(page.marked()).toBe('Der **Rohbau**')
  })
})

describe('signs in pasted words', () => {
  function pasted(text: string): string {
    const page = writePage('')
    page.editor.view.pasteHTML(`<p>${text}</p>`, new Event('paste') as ClipboardEvent)
    return page.marked()
  }

  it('follow the same rule', () => {
    expect(pasted('Raum 3 * 4 * 2,5 m')).toBe('Raum 3 * 4 * 2,5 m')
    expect(pasted('A_1 _ B_2 und Datei _alt_neu')).toBe('A_1 _ B_2 und Datei _alt_neu')
    expect(pasted('Der *Rohbau* und das **Dach** stehen')).toBe('Der <i>Rohbau</> und das <b>Dach</> stehen')
  })
})

describe('the patterns of the signs', () => {
  it.each(Object.entries(SIGNS))('read half a million characters in one go: %s', (sign, { typed, pasted }) => {
    const opened = sign + 'a'.repeat(500_000)
    const reopened = `${sign}a `.repeat(125_000)
    const loose = ` ${sign[0]}`.repeat(250_000)
    for (const text of [opened, reopened, loose]) {
      expect(typed.test(text)).toBe(false)
      expect(text.replaceAll(pasted, '')).toBe(text)
    }
  })
})
