import { describe, expect, it } from 'vitest'
import { findCitedWords } from './cited-words'

const PAGE = [
  'Baubeschreibung',
  'Die Raumhöhe beträgt 2,50 m im Erdgeschoss.',
  'Im Dachgeschoss gilt eine lichte Höhe von 2,20 m.',
  'Außenwand',
  'Holzrahmen, 24 cm Zellulose',
  'Der Fluchtweg im Hof bleibt frei. Er ist 38 m lang.',
].join('\n')

const shown = (snippet: string, text = PAGE): string | null => {
  const span = findCitedWords(text, snippet)
  return span && text.slice(span.start, span.end)
}

describe('the words a citation read', () => {
  it('are found though the source writes them with marks the page does not show', () => {
    expect(shown('Die **Raumhöhe** beträgt [2,50 m](https://example.com) im Erdgeschoss.')).toBe('Die Raumhöhe beträgt 2,50 m im Erdgeschoss')
  })

  it('are found below the path of headings an excerpt starts with', () => {
    expect(shown('Projekt › Räume\n\nIm Dachgeschoss gilt eine lichte Höhe von 2,20 m.')).toBe('Im Dachgeschoss gilt eine lichte Höhe von 2,20 m')
  })

  it('reach from the first block of an excerpt to its last', () => {
    expect(shown('Die Raumhöhe beträgt 2,50 m im Erdgeschoss.\n\nIm Dachgeschoss gilt eine lichte Höhe von 2,20 m.')).toBe(
      'Die Raumhöhe beträgt 2,50 m im Erdgeschoss.\nIm Dachgeschoss gilt eine lichte Höhe von 2,20 m'
    )
  })

  it('are found cell by cell where the excerpt is a table', () => {
    expect(shown('| Bauteil | Aufbau |\n| --- | --- |\n| Außenwand | Holzrahmen, 24 cm Zellulose |')).toContain('Holzrahmen, 24 cm Zellulose')
  })

  it('are found inside an element written as a directive', () => {
    expect(shown(':::callout{tone="warning"}\nDer Fluchtweg im Hof bleibt frei.\n:::')).toBe('Der Fluchtweg im Hof bleibt frei')
  })

  it('are found by the sentence that still stands after its neighbour was rewritten', () => {
    expect(shown('Der Fluchtweg im Hof bleibt frei. Er misst höchstens vierzig Meter bis zur Straße.')).toBe('Der Fluchtweg im Hof bleibt frei')
  })

  it('are not guessed where the page no longer says them', () => {
    expect(shown('Die Tiefgarage hat zwölf Stellplätze.')).toBeNull()
    expect(shown('')).toBeNull()
  })
})
