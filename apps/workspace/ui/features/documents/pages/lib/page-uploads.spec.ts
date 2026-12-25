import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeEditedPages, pastingPage, picture, type PastingPage } from './pasting.fixtures'

afterEach(() => {
  closeEditedPages()
  vi.restoreAllMocks()
})

const TABLE = '| Raum | Notiz |\n| - | - |\n| Aula | hell |'
const waiting = (page: PastingPage): string[] => Array.from(page.editor.view.dom.querySelectorAll('[data-testid=page-upload]'), (place) => place.textContent ?? '')
const blocks = (page: PastingPage): string[] => page.editor.state.doc.children.map((node) => (node.type.name === 'image' ? String(node.attrs.src).split('/')[3] ?? '' : node.type.name === 'table' ? 'table' : node.textContent))
const typeAt = (page: PastingPage, text: string, words: string): void => {
  page.caretAt(text, 'end')
  page.editor.commands.insertContent(words)
}

describe('a picture that is pasted', () => {
  it('comes to the place it was pasted at, wherever the writing goes on meanwhile', async () => {
    const page = pastingPage('Oben\n\nMitte\n\nUnten')
    page.caretAt('Oben', 'end')
    page.paste({ files: [picture('a.png')] })
    expect(waiting(page)).toEqual(['… a.png'])
    typeAt(page, 'Oben', ' neu')
    page.editor.commands.insertContentAt(0, { type: 'paragraph', content: [{ type: 'text', text: 'Davor' }] })
    typeAt(page, 'Unten', ' geschrieben')
    page.editor.commands.setTextSelection(page.editor.state.selection.from - 4)
    const caret = page.caret()
    await page.uploads[0]?.arrive()
    expect(blocks(page)).toEqual(['Davor', 'Oben neu', 'a.png', 'Mitte', 'Unten geschrieben'])
    expect(page.caret()).toBe(caret)
    expect(waiting(page)).toEqual([])
    page.undo()
    expect(blocks(page)).toEqual(['Davor', 'Oben neu', 'Mitte', 'Unten geschrieben'])
  })

  it('keeps its place while the block it stands below is split or goes', async () => {
    const page = pastingPage('Oben\n\nMitte\n\nUnten')
    page.caretAt('Mitte', 'end')
    page.paste({ files: [picture('a.png')] })
    page.editor.commands.setTextSelection(page.editor.state.selection.from - 3)
    page.editor.commands.splitBlock()
    page.editor.commands.deleteRange({ from: page.placeOf('tte'), to: page.placeOf('Unten') })
    await page.uploads[0]?.arrive()
    expect(blocks(page)).toEqual(['Oben', 'Mi', 'a.png', 'Unten'])
  })

  it('goes on after the line it replaced nothing in, and before an empty one', async () => {
    const page = pastingPage('')
    page.paste({ files: [picture('a.png')] })
    page.editor.commands.insertContent('Darunter')
    await page.uploads[0]?.arrive()
    expect(blocks(page)).toEqual(['a.png', 'Darunter'])
  })

  it('stands below the table when it is pasted into a cell', async () => {
    const page = pastingPage(`${TABLE}\n\nUnten`)
    page.caretAt('Aula', 'end')
    page.paste({ files: [picture('a.png')] })
    page.editor.commands.insertContent(' Nord')
    await page.uploads[0]?.arrive()
    expect(blocks(page)).toEqual(['table', 'a.png', 'Unten'])
    expect(page.written()).toContain('| Aula Nord | hell |')
  })

  it('keeps the order of several, whichever arrives first, and leaves out the one that failed', async () => {
    const page = pastingPage('Oben')
    page.caretAt('Oben', 'end')
    page.paste({ files: [picture('a.png'), picture('b.png'), picture('c.png')] })
    expect(waiting(page)).toEqual(['… a.png', '… b.png', '… c.png'])
    await page.uploads[2]?.arrive()
    await page.uploads[1]?.fail()
    expect(waiting(page)).toEqual(['… a.png', '… c.png'])
    expect(page.failed).toEqual(['b.png'])
    await page.uploads[0]?.arrive()
    expect(blocks(page)).toEqual(['Oben', 'a.png', 'c.png'])
    page.undo()
    expect(blocks(page)).toEqual(['Oben'])
  })

  it('stands in the order it was pasted in when the second paste arrives first', async () => {
    const page = pastingPage('Oben')
    page.caretAt('Oben', 'end')
    page.paste({ files: [picture('a.png')] })
    page.paste({ files: [picture('b.png')] })
    expect(waiting(page)).toEqual(['… a.png', '… b.png'])
    await page.uploads[1]?.arrive()
    await page.uploads[0]?.arrive()
    expect(blocks(page)).toEqual(['Oben', 'a.png', 'b.png'])
  })

  it('is told and gone when its upload fails', async () => {
    const page = pastingPage('Oben')
    page.paste({ files: [picture('a.png')] })
    await page.uploads[0]?.fail()
    expect([page.failed, waiting(page), blocks(page)]).toEqual([['a.png'], [], ['Oben']])
  })

  it('is told when the page was left before it arrived, which keeps the tab open until then', async () => {
    const asksBeforeClosing = (): boolean => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    const page = pastingPage('Oben')
    page.paste({ files: [picture('a.png'), picture('b.png'), picture('c.png')] })
    expect(asksBeforeClosing()).toBe(true)
    closeEditedPages()
    await page.uploads[0]?.arrive()
    await page.uploads[1]?.fail()
    expect([asksBeforeClosing(), page.leftBehind]).toEqual([true, []])
    await page.uploads[2]?.arrive()
    expect([asksBeforeClosing(), page.failed, page.leftBehind]).toEqual([false, ['b.png'], ['a.png', 'c.png']])
  })

  it('is taken as the file where the clipboard holds one beside its address', () => {
    const page = pastingPage('Oben')
    page.paste({ html: '<meta charset="utf-8"><img src="https://news.example/a.jpg">', files: [picture('a.png')] })
    expect([waiting(page), page.leftOut]).toEqual([['… a.png'], []])
  })

  it('takes the place of the line it stands alone in', () => {
    const page = pastingPage('')
    page.paste({ html: '<p>davor</p><p><img src="/api/documents/a.png/file"><img src="/api/documents/b.png/file"></p><p>danach</p>' })
    expect(blocks(page)).toEqual(['davor', 'a.png', 'b.png', 'danach'])
  })

  it('says how many were not taken over and changes nothing where only an address is there', () => {
    const page = pastingPage('Oben')
    page.editor.commands.selectAll()
    page.paste({ html: '<img src="https://news.example/a.jpg"><img src="https://news.example/b.jpg">' })
    expect([page.leftOut, blocks(page)]).toEqual([[2], ['Oben']])
  })

  it('is uploaded at its place in the text where it is written out in it', async () => {
    const page = pastingPage('Oben\n\nUnten')
    page.caretAt('Oben', 'end')
    page.paste({ html: '<p>davor <img src="data:image/png;base64,iVBORw0KGgo="></p><p>danach</p>' })
    expect(blocks(page)).toEqual(['Obendavor', 'danach', 'Unten'])
    expect(page.uploads[0]?.file.type).toBe('image/png')
    await page.uploads[0]?.arrive()
    expect(blocks(page)).toEqual(['Obendavor', 'image.png', 'danach', 'Unten'])
    page.undo()
    page.undo()
    expect(blocks(page)).toEqual(['Oben', 'Unten'])
  })
})

describe('a picture that is dropped', () => {
  const overHalf = (page: PastingPage, text: string) => {
    const element = page.editor.view.nodeDOM(page.placeOf(text)) as HTMLElement
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 600, 20))
    return page.placeOf(text) + 3
  }

  it.each([
    ['above', 104, ['Oben', 'a.png', 'Mitte', 'Unten']],
    ['below', 116, ['Oben', 'Mitte', 'a.png', 'Unten']],
  ])('stands %s the line under the pointer and never cuts it', async (_, y, expected) => {
    const page = pastingPage('Oben\n\nMitte\n\nUnten')
    page.drop({ files: [picture('a.png')] }, { pos: overHalf(page, 'Mitte'), y })
    await page.uploads[0]?.arrive()
    expect(blocks(page)).toEqual(expected)
  })

  it('stands below the table where the pointer is over a cell', async () => {
    const page = pastingPage(`Oben\n\n${TABLE}\n\nUnten`)
    page.drop({ files: [picture('a.png')] }, { pos: page.placeOf('Aula') + 2 })
    await page.uploads[0]?.arrive()
    expect(blocks(page)).toEqual(['Oben', 'table', 'a.png', 'Unten'])
  })

  it('stands in the point of a list and is there after the page is opened again', async () => {
    const page = pastingPage('- Keller\n- Dach')
    page.caretAt('Keller', 'end')
    page.paste({ files: [picture('a.png')] })
    await page.uploads[0]?.arrive()
    expect(page.shape()).toEqual(['bulletList[listItem[paragraph:Keller, image], listItem[paragraph:Dach]]'])
    expect(pastingPage(page.written()).shape()).toEqual(page.shape())
  })
})

it('text dropped on a cell stays in it', () => {
  const page = pastingPage(TABLE)
  page.drop({ html: '<p>eins</p><p>zwei</p>' }, { pos: page.placeOf('hell') + 5 })
  expect(page.written()).toBe('| Raum | Notiz |\n| - | - |\n| Aula | helleins<br>zwei |')
  page.undo()
  expect(page.written()).toBe(TABLE)
})
