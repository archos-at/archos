import { afterEach, describe, expect, it } from 'vitest'
import { EMPTY_LINE } from './markdown-to-blocks'
import { ARTICLE, DOCS_DOCUMENT, MAIL, NOTES_PAGE, NOTES_TEXT, OFFICE_DOCUMENT, ONLINE_DOCUMENT, SPREADSHEET, TYPED_OFFICE_LIST } from './pasted-sources.fixtures'
import { closeEditedPages, pastingPage, picture, type Clipboard, type PastingPage } from './pasting.fixtures'

afterEach(closeEditedPages)

function pasted(clipboard: Clipboard, into = ''): PastingPage {
  const page = pastingPage(into)
  page.editor.commands.focus('end')
  const { doc } = page.editor.state
  page.paste(clipboard)
  const after = page.editor.state.doc
  page.undo()
  expect(page.editor.state.doc.toJSON()).toEqual(doc.toJSON())
  page.editor.commands.redo()
  expect(page.editor.state.doc.toJSON()).toEqual(after.toJSON())
  return page
}

describe('what a word processor puts on the clipboard', () => {
  it('has its lists as lists, one inside the other, and the number of a heading as words', () => {
    expect(pasted({ html: OFFICE_DOCUMENT }).written()).toBe(
      [
        '## 2.1 Baubeschreibung',
        'Der Neubau hat **drei** Geschosse.',
        EMPTY_LINE,
        '- Keller\n  - Technik\n- Dach',
        '1. Erstens\n   1. davon\n2. Zweitens',
        '| **Raum** | Offen |\n| - | - |\n| Aula<br>Nord | • Rinne<br>• First |',
      ].join('\n\n')
    )
  })

  it('has them as lists where only their typed signs are left', () => {
    expect(pasted({ html: TYPED_OFFICE_LIST }).written()).toBe('- Keller\n\n1. Erstens\n2. Zweitens')
  })

  it('has them as lists from its page on the web, where every point is a list of its own', () => {
    expect(pasted({ html: ONLINE_DOCUMENT }).written()).toBe('Offen ist\n\n- Keller\n  - Technik\n- Dach\n\n1. Erstens\n2. Zweitens')
  })

  it('is not bold as a whole, and has its to-dos ticked as they were', () => {
    const page = pasted({ html: DOCS_DOCUMENT })
    expect(page.written()).toBe(
      ['## Stand', 'Der Rohbau ist **fertig**.', EMPTY_LINE, '- Keller\n  - Technik\n- Dach', '* [ ] Statik prüfen\n* [x] ~~Vermessen~~', '| **Raum** | **m2** |\n| - | - |\n| Aula | 210 |'].join('\n\n')
    )
    expect([page.uploads.length, page.leftOut]).toEqual([0, []])
  })
})

describe('what a spreadsheet puts on the clipboard', () => {
  it('becomes the table, without hidden rows and without the picture of it', () => {
    const page = pasted({ html: SPREADSHEET, text: 'Raum\tFläche\tNotiz', files: [picture('image.png')] })
    expect(page.written()).toBe('| Raum | Fläche | Notiz |\n| - | -: | - |\n| Aula | 1.210,50 | hell<br>hoch |\n| Bad 2\\*3\\*4 | 12 | |')
    expect(page.uploads).toHaveLength(0)
  })

  it('becomes a table from its text alone, whatever stands in the cells', () => {
    expect(pasted({ text: 'Raum\tNotiz\n"Aula\nNord"\t2*3*4\nBad' + '\t' }).written()).toBe('| Raum | Notiz |\n| - | - |\n| Aula<br>Nord | 2\\*3\\*4 |\n| Bad | |')
  })
})

describe('what a mail and an article put on the clipboard', () => {
  it('keeps words, links and line breaks of a mail and says what is missing', () => {
    const page = pasted({ html: MAIL })
    expect(page.written()).toBe(`Guten Tag,\n\n${EMPTY_LINE}\n\ndie Pläne liegen [hier](https://example.org/plan).\\\nBitte bis Montag.`)
    expect(page.leftOut).toEqual([1])
  })

  it('is not one long line where a mail stands in a frame', () => {
    const page = pasted({ html: '<table width="100%"><tr><td><table><tr><td><h2>Angebot</h2><p>Guten Tag,</p><ul><li>Dach</li></ul><p>siehe <a href="#_ftn1">[1]</a></p></td></tr></table></td></tr></table>' })
    expect(page.written()).toBe('## Angebot\n\nGuten Tag,\n\n- Dach\n\nsiehe \\[1]')
  })

  it('keeps the text of an article without its buttons and without hidden pictures', () => {
    const page = pasted({ html: ARTICLE })
    expect(page.written()).toBe(
      ['# Holzbau heute', 'Die Halle', 'Holz **trägt** und *dämmt*, [sagt eine Studie](https://news.example/a?b=1).', '> Leicht und warm.', '3. Fichte\n4. Lärche', '```js\nconst a = 1\nconst b = 2\n```', '---'].join('\n\n')
    )
    expect(page.leftOut).toEqual([1])
  })
})

describe('what another page tool puts on the clipboard', () => {
  it('has its callout, its to-dos, its toggle and its table', () => {
    const page = pasted({ html: NOTES_PAGE })
    expect(page.written()).toBe(
      [
        '### Übergabe',
        ':::callout{tone="tip" icon="💡"}\nSchlüssel liegt im Büro.\n:::',
        '- [ ] Statik prüfen\n- [x] Gerüst bestellen',
        '* Keller\n  * Pumpe',
        ':::details[Fragen]\nWer hat den Schlüssel?\n:::',
        '| Raum | Stand |\n| - | - |\n| Aula | fertig<br>am 3. |',
        '```javascript\nconst a = 1;\n```',
        'Links steht das eine.',
        'Rechts das andere.',
      ].join('\n\n')
    )
    expect(page.leftOut).toEqual([1])
  })

  it('has them from its text alone too', () => {
    expect(pasted({ text: NOTES_TEXT }).written()).toBe(
      ['### Übergabe', ':::callout{tone="tip" icon="💡"}\nSchlüssel liegt im Büro.\n:::', '- [ ] Statik prüfen\n- [x] Gerüst bestellen', ':::details[Fragen]\nWer hat den Schlüssel?\n:::'].join('\n\n')
    )
  })
})
