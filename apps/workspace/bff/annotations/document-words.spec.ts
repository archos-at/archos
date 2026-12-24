import { describe, expect, it } from 'vitest'
import { wordsOfMarkdown } from './document-words'

const DOCUMENT = '/app/documents?doc=11111111-0000-4000-8000-000000000001'

describe('the words a reader sees of a Markdown text', () => {
  it('has no emphasis marks, link targets or list signs', () => {
    expect(wordsOfMarkdown(`## Über **uns**\n\n- Die _Tür_ in [Grundriss](${DOCUMENT}), \`T30\`\n- [x] erledigt`)).toBe('Über uns\nDie Tür in Grundriss, T30\nerledigt')
  })

  it('has each cell of a table on a line, without the pipes', () => {
    expect(wordsOfMarkdown('| Raum | Fläche |\n| --- | ---: |\n| Küche | 12 m² |')).toBe('Raum\nFläche\nKüche\n12 m²')
  })

  it('has the words inside a callout and columns, not the lines that open them', () => {
    expect(wordsOfMarkdown('::::columns\n:::column\nLinks\n:::\n:::column\n:::callout{tone="tip"}\nRechts\n:::\n:::\n::::')).toBe('Links\nRechts')
    expect(wordsOfMarkdown(':::details[Mehr dazu]\nDarunter\n:::')).toBe('Mehr dazu\nDarunter')
  })

  it('has the title of a page card and the name of a person', () => {
    expect(wordsOfMarkdown(`::page[Bauherren-Protokoll]{href="${DOCUMENT}"}`)).toBe('Bauherren-Protokoll')
    expect(wordsOfMarkdown('Mit :person[Anna Weber]{user="user_1"} klären')).toBe('Mit Anna Weber klären')
    expect(wordsOfMarkdown('::contents')).toBe('')
  })

  it('has the sentence without the source behind it', () => {
    expect(wordsOfMarkdown('Mindestens 1,20 m :cite[Plan, S. 3]{document="a.pdf" page="3"}, lichte Breite')).toBe('Mindestens 1,20 m, lichte Breite')
  })

  it('keeps words that only look like a directive', () => {
    expect(wordsOfMarkdown('Hinweis:siehe Plan, 10:30 Uhr')).toBe('Hinweis:siehe Plan, 10:30 Uhr')
  })
})
