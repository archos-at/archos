import { describe, expect, it } from 'vitest'
import { documentsLinkedIn, documentsNamedIn, nearestLine, storedPageText, withEdit, withoutBlankEdges } from './page-text'

const WALL = '6d0c1c7e-4a55-4f3e-9d3f-0a1b2c3d4e5f'
const ROOF = '0b8f7a52-1111-4222-8333-944455566677'

describe('the documents a page names', () => {
  it('are found on every shelf, in relative and absolute links, each once', () => {
    const markdown = [
      `Siehe [Wandaufbau](/app/office-shelf?doc=${WALL}) und [Dach](https://archos.example/app/projects/p1/files?folder=x&doc=${ROOF}).`,
      `Noch einmal [Wandaufbau](/app/office-shelf?doc=${WALL.toUpperCase()}).`,
    ].join('\n')
    expect(documentsNamedIn(markdown)).toEqual([WALL, ROOF])
  })

  it('are not guessed from other links', () => {
    expect(documentsNamedIn(`[Extern](https://example.com/?doc=${WALL}) ${WALL} [Projekt](/app/projects/p1)`)).toEqual([])
  })
})

describe('the documents a page leads to', () => {
  it('are those it links and those it cites, each once, and no file of the base knowledge', () => {
    const [linked, cited] = ['11111111-0000-4000-8000-000000000001', '22222222-0000-4000-8000-00000000000A']
    const cite = (document: string): string => `:cite[A]{document="${document}"}`
    expect(documentsLinkedIn(`[a](/app/x?doc=${linked})${cite(cited)}${cite(cited.toLowerCase())}${cite(linked)}${cite('a.pdf')}`)).toEqual([linked, cited.toLowerCase()])
  })
})

describe('a text edit', () => {
  it('replaces the one place its text is at', () => {
    expect(withEdit('U-Wert 0,20\n', { oldText: '0,20', newText: '0,18' })).toEqual({ ok: true, text: 'U-Wert 0,18\n' })
  })

  it('is refused where the text is missing, and where it is there more than once, with how often, overlaps included', () => {
    expect(withEdit('a\n', { oldText: 'b', newText: 'c' })).toEqual({ ok: false, reason: 'not_found' })
    expect(withEdit('aaa', { oldText: 'aa', newText: 'b' })).toEqual({ ok: false, reason: 'found_more_than_once', count: 2 })
  })

  it('changes every place when asked to', () => {
    expect(withEdit('EI 60, EI 60 und EI 90', { oldText: 'EI 60', newText: 'EI 30', replaceAll: true })).toEqual({ ok: true, text: 'EI 30, EI 30 und EI 90' })
  })

  it('keeps replacement patterns as plain text', () => {
    expect(withEdit('Preis', { oldText: 'Preis', newText: '$& $1' })).toEqual({ ok: true, text: '$& $1' })
  })
})

describe('the nearest line', () => {
  const PAGE = '## Dachaufbau\n\nDer U-Wert des Dachs beträgt 0,20 W/m²K.\n\n- [ ] Statiker beauftragen\n- [ ] Vermesser beauftragen\n'

  it('is the one that says almost the same', () => {
    expect(nearestLine(PAGE, '- [x] Statiker beauftragen')).toBe('- [ ] Statiker beauftragen')
    expect(nearestLine(PAGE, 'U-Wert des Dachs beträgt 0,2 W/m2K')).toBe('Der U-Wert des Dachs beträgt 0,20 W/m²K.')
  })

  it('is the line a fragment lies in, and the shortest of several', () => {
    expect(nearestLine(PAGE, 'Vermesser beauftragen')).toBe('- [ ] Vermesser beauftragen')
    expect(nearestLine(`${PAGE}\nDachaufbau und mehr`, 'dachaufbau')).toBe('## Dachaufbau')
  })

  it('of several lines looks at the first the page does not have', () => {
    expect(nearestLine(PAGE, '## Dachaufbau\n\nDer U-Wert des Dachs beträgt 0,18 W/m²K.')).toBe('Der U-Wert des Dachs beträgt 0,20 W/m²K.')
  })

  it('is none when nothing comes close, or when only the breaks between the lines differ', () => {
    expect(nearestLine(PAGE, 'Brandabschnitte')).toBeNull()
    expect(nearestLine(PAGE, '- [ ] Vermesser beauftragen\n- [ ] Statiker beauftragen')).toBeNull()
  })
})

describe('what a page stores', () => {
  it('is never an empty file', () => {
    expect(storedPageText('')).toBe('\n')
    expect(storedPageText('# A')).toBe('# A')
  })

  it('loses blank lines at its edges, not the indent of its first line', () => {
    expect(withoutBlankEdges('\n  \n    code\n\n')).toBe('    code')
  })
})
