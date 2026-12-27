import { afterEach, describe, expect, it, vi } from 'vitest'
import { COPIED_MARKDOWN, copyMarkdownToClipboard } from '@/shared/utils/clipboard-rich'
import { closeEditedPages, pastingPage, type Clipboard, type PastingPage } from './pasting.fixtures'

afterEach(() => {
  closeEditedPages()
  vi.unstubAllGlobals()
})

function choose(page: PastingPage, from: string, to = from): PastingPage {
  page.caretAt(to, 'end')
  const end = page.editor.state.selection.to
  page.caretAt(from)
  page.editor.commands.setTextSelection({ from: page.editor.state.selection.from, to: end })
  return page
}

const MIXED: Clipboard = { html: '<h2>Stand</h2><p>fertig</p><ul><li>Dach</li></ul>' }
const TEXT: Clipboard = { text: '## Stand\nfertig\n\n- Dach' }

describe('over a selection', () => {
  it.each([
    ['the words of a line', 'Alles offen hier', 'offen', 'offen', ['paragraph:Alles ', 'heading:Stand', 'paragraph:fertig', 'bulletList[listItem[paragraph:Dach]]', 'paragraph: hier']],
    ['a whole line', 'Oben\n\nMitte\n\nUnten', 'Mitte', 'Mitte', ['paragraph:Oben', 'heading:Stand', 'paragraph:fertig', 'bulletList[listItem[paragraph:Dach]]', 'paragraph:Unten']],
    ['several lines', 'Oben\n\nMitte\n\nUnten', 'Oben', 'Mitte', ['heading:Stand', 'paragraph:fertig', 'bulletList[listItem[paragraph:Dach]]', 'paragraph:Unten']],
  ])('what is pasted takes the place of %s and nothing else', (_, markdown, from, to, shape) => {
    for (const clipboard of [MIXED, TEXT]) {
      const page = choose(pastingPage(markdown), from, to)
      const before = page.editor.state.doc.toJSON()
      page.paste(clipboard)
      expect(page.shape()).toEqual(shape)
      page.undo()
      expect(page.editor.state.doc.toJSON()).toEqual(before)
    }
  })

  it('an address becomes the link of the words, in a cell too', () => {
    for (const markdown of ['Siehe Plan hier', '| Siehe Plan hier | b |\n| - | - |\n| c | d |']) {
      const page = choose(pastingPage(markdown), 'Plan')
      page.paste({ text: 'https://example.org/plan' })
      expect(page.written()).toContain('Siehe [Plan](https://example.org/plan) hier')
    }
  })
})

describe('in other places', () => {
  it('stays text as it is in a code block', () => {
    const page = pastingPage('```js\nconst a\n```')
    page.caretAt('const a', 'end')
    page.paste({ html: '<h2>Stand</h2>', text: '# Stand\n- [ ] x' })
    expect(page.written()).toBe('```js\nconst a# Stand\n- [ ] x\n```')
  })

  it('stands in a callout, a quote and a toggle', () => {
    for (const [markdown, holder] of [[':::callout{tone="note"}\nHallo\n:::', 'callout[paragraph:Hallo'], ['> Hallo', 'blockquote[paragraph:Hallo'], [':::details[Fragen]\nHallo\n:::', 'toggle[toggleSummary:Fragen, paragraph:Hallo']] as const) {
      const page = pastingPage(markdown)
      page.caretAt('Hallo', 'end')
      page.paste(MIXED)
      expect(page.shape()).toEqual([`${holder}, heading:Stand, paragraph:fertig, bulletList[listItem[paragraph:Dach]]]`])
      page.undo()
      expect(page.written()).toBe(pastingPage(markdown).written())
    }
  })

  it('leaves code from a code editor code, and its words in a cell', () => {
    const code: Clipboard = { html: '<div style="font-family: monospace"><div>const a = 1</div><div>const b = 2</div></div>', text: 'const a = 1\nconst b = 2', from: { 'vscode-editor-data': '{"mode":"typescript"}' } }
    const page = pastingPage('')
    page.paste(code)
    expect(page.written()).toBe('```typescript\nconst a = 1\nconst b = 2\n```')
    const table = pastingPage('| a | b |\n| - | - |\n| Aula | d |')
    table.caretAt('Aula', 'end')
    table.paste(code)
    expect(table.written()).toBe('| a | b |\n| - | - |\n| Aulaconst a = 1<br>const b = 2 | d |')
  })
})

it('an answer of the chat is the same on a page as in the chat', async () => {
  const written: Record<string, Blob> = {}
  vi.stubGlobal('ClipboardItem', class { constructor(readonly items: Record<string, Blob>) {} })
  vi.stubGlobal('navigator', { clipboard: { write: async ([item]: { items: Record<string, Blob> }[]) => void Object.assign(written, item?.items) } })
  const answer = '## Ergebnis\n\nDie Fläche ist $A = 3$ m2.\n\n$$\na^2\n$$\n\n- [ ] prüfen\n- [x] messen\n\n| Raum | m2 |\n| - | -: |\n| Aula | 210 |'
  await copyMarkdownToClipboard(answer)
  vi.unstubAllGlobals()
  const [html, text] = await Promise.all([written['text/html']?.text(), written['text/plain']?.text()])
  expect(html).toContain(COPIED_MARKDOWN)
  const page = pastingPage('')
  page.paste({ html, text })
  expect(page.written()).toBe(pastingPage(answer).written())
})

it('a very large paste is taken whole', () => {
  const rows = Array.from({ length: 1_500 }, (_, row) => `Raum ${row}\t${row}\tOG ${row % 5}`)
  const lines = Array.from({ length: 4_000 }, (_, line) => `Zeile ${line} mit einigen Worten`)
  const table = pastingPage('')
  table.paste({ text: rows.join('\n') })
  expect(table.editor.state.doc.firstChild?.childCount).toBe(1_500)
  const words = pastingPage('')
  words.paste({ html: lines.map((line) => `<p class=MsoNormal>${line}<o:p></o:p></p>`).join('') })
  expect(words.editor.state.doc.childCount).toBe(4_000)
  const text = pastingPage('')
  text.paste({ text: lines.join('\n') })
  expect(text.editor.state.doc.childCount).toBe(4_000)
})
