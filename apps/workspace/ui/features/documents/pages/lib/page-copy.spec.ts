import { afterEach, describe, expect, it } from 'vitest'
import { CellSelection } from '@tiptap/pm/tables'
import { closeEditedPages, pastingPage, type PastingPage } from './pasting.fixtures'

afterEach(closeEditedPages)

const all = (page: PastingPage): PastingPage => {
  page.editor.commands.selectAll()
  return page
}
const textOf = (markdown: string): string => all(pastingPage(markdown)).copied().text

const DOCUMENT = '/app/projects/p1/files?doc=0b6f2d1e-3c4a-4f5b-8a6c-1d2e3f4a5b6c'
const PAGE = [
  '# Übergabe',
  'Der **Rohbau** ist fertig, siehe [Plan EG](' + DOCUMENT + ').\\\nBitte prüfen.',
  '- Keller\n  - Pumpe\n- Dach',
  '3. Fichte\n4. Lärche',
  '- [ ] Statik\n- [x] Gerüst',
  '| Raum | Notiz |\n| - | - |\n| Aula | hell<br>hoch |',
  ':::callout{tone="tip" icon="💡"}\nSchlüssel im Büro.\n:::',
  ':::details[Fragen]\nWer?\n:::',
  '> Leicht und warm.',
  '$$\na^2 + b^2\n$$',
  '```mermaid\nflowchart LR\n  A --> B\n```',
  '```js\nconst a = 1\n```',
  '---',
  'Fläche $A = 3$ m2.',
].join('\n\n')

describe('a page copied as text', () => {
  it('reads as a person would type it into a mail', () => {
    expect(textOf(PAGE)).toBe(
      [
        'Übergabe',
        'Der Rohbau ist fertig, siehe Plan EG.\nBitte prüfen.',
        '- Keller\n  - Pumpe\n- Dach',
        '3. Fichte\n4. Lärche',
        '[ ] Statik\n[x] Gerüst',
        'Raum\tNotiz\nAula\thell hoch',
        '💡 Schlüssel im Büro.',
        'Fragen\n\nWer?',
        'Leicht und warm.',
        'a^2 + b^2',
        'flowchart LR\n  A --> B',
        'const a = 1',
        '---',
        'Fläche A = 3 m2.',
      ].join('\n\n')
    )
  })

  it('is only the words where only words are chosen', () => {
    const page = pastingPage('- Keller und Dach')
    page.caretAt('Keller', 'end')
    const { from } = page.editor.state.selection
    page.editor.commands.setTextSelection({ from: from - 6, to: from })
    expect(page.copied().text).toBe('Keller')
  })

  it('has tabs between the cells that are chosen', () => {
    const page = pastingPage('| Raum | Notiz |\n| - | - |\n| Aula | hell |\n| Bad | klein |')
    const { state, view } = page.editor
    const cell = (text: string) => state.doc.resolve(page.placeOf(text) - 1)
    view.dispatch(state.tr.setSelection(new CellSelection(cell('Aula'), cell('klein'))))
    expect(page.copied().text).toBe('Aula\thell\nBad\tklein')
  })
})

describe('a page copied into a page', () => {
  it('is the same page', () => {
    const { html, text } = all(pastingPage(PAGE)).copied()
    const page = pastingPage('')
    page.paste({ html, text })
    expect(page.written()).toBe(pastingPage(PAGE).written())
  })

  it('shows its links and formulas to a program that knows neither', () => {
    const shown = new DOMParser().parseFromString(all(pastingPage(PAGE)).copied().html, 'text/html')
    expect(shown.querySelector('a')?.textContent).toBe('Plan EG')
    expect(shown.querySelector('a')?.href).toBe(`${window.location.origin}${DOCUMENT}`)
    expect(shown.body.textContent).toContain('Fläche A = 3 m2.')
  })

  it('spreads the cells that were copied over the cells they are pasted on', () => {
    const page = pastingPage('| Raum | Notiz |\n| - | - |\n| Aula | hell |\n| Bad | klein |')
    const { state, view } = page.editor
    const cell = (text: string) => state.doc.resolve(page.placeOf(text) - 1)
    view.dispatch(state.tr.setSelection(new CellSelection(cell('Raum'), cell('hell'))))
    const copied = page.copied()
    page.caretAt('Bad')
    page.paste(copied)
    expect(page.written()).toBe('| Raum | Notiz |\n| - | - |\n| Aula | hell |\n| Raum | Notiz |\n| Aula | hell |')
  })
})
