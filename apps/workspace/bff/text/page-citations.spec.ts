// @disk-inputs: ../../packages/agent/tests/fixtures/page_citations.json
/**
 * @vitest-environment node
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { citationAttributes, citationKey, citationOf, citationsIn, withCitations, withCitationsNamed, withoutCitations, withoutCutCitation, writtenCitation, type PageCitation } from './page-citations'

const DOCUMENT = '6d0c1c7e-4a55-4f3e-9d3f-0a1b2c3d4e5f'

const WRITTEN = JSON.parse(readFileSync(join(process.cwd(), '..', '..', 'packages', 'agent', 'tests', 'fixtures', 'page_citations.json'), 'utf8')) as Array<{
  citation: PageCitation
  written: string
}>

describe('a citation as the in-product agent writes it', () => {
  it.each(WRITTEN)('is written the same here, and read back: $citation.label', ({ citation, written }) => {
    expect(writtenCitation(citation)).toBe(written)
    expect(citationsIn(`Text ${written}.`)).toEqual([citation])
  })
})

describe('a citation on a page', () => {
  it('names a document, its place and the words there', () => {
    expect(citationsIn(`Die Laufbreite beträgt 1,20 m.:cite[Brandschutzkonzept, S. 5]{document="${DOCUMENT}" page="5" clause="3.1" quote="mindestens 1,20 m"}`)).toEqual([
      { label: 'Brandschutzkonzept, S. 5', document: DOCUMENT, url: null, page: 5, clause: '3.1', quote: 'mindestens 1,20 m' },
    ])
  })

  it('names an address on the web instead', () => {
    expect(citationsIn(':cite[§ 88 Abs. 1]{url="https://example.org/a?b=1&c=2" quote="Bauwerke \\d"}')[0]).toMatchObject({ document: null, url: 'https://example.org/a?b=1&c=2', page: null })
  })

  it('keeps quotation marks and braces of the words it quotes', () => {
    expect(citationsIn(`:cite[a]{document='x.pdf' quote="ein &quot;Fluchtweg&quot; {1} &amp; 'mehr'"}`)[0]?.quote).toBe(`ein "Fluchtweg" {1} & 'mehr'`)
  })

  it('is one source however often the page cites the same place', () => {
    const one = `:cite[Plan]{document="${DOCUMENT}" page="2"}`
    expect(citationsIn(`a${one} b${one} c:cite[Plan]{document="${DOCUMENT}" page="3"}`).map(({ page }) => page)).toEqual([2, 3])
  })

  it.each([
    ['without a source', ':cite[Plan]{page="2"}'],
    ['without a label', `:cite[]{document="${DOCUMENT}"}`],
    ['with an address that is no https', ':cite[a]{url="javascript:alert(1)"}'],
    ['in code', `\`:cite[Plan]{document="${DOCUMENT}"}\`\n\n\`\`\`\n:cite[Plan]{document="${DOCUMENT}"}\n\`\`\``],
    ['with a backslash before it', `\\:cite[Plan]{document="${DOCUMENT}"}`],
  ])('is none %s', (_, markdown) => {
    expect(citationsIn(markdown)).toEqual([])
  })

  it('is replaced where it stands, and only there', () => {
    const text = `Eins:cite[A]{document="a.pdf"}, \`:cite[A]{document="a.pdf"}\` zwei`
    expect(withCitations(text, ({ label }) => ` (${label})`)).toBe('Eins (A), `:cite[A]{document="a.pdf"}` zwei')
  })

  it('states only what it knows, and one key however it is written', () => {
    const citation = citationOf('A', { document: 'a.pdf', page: '3', quote: '' })
    expect(citation && citationAttributes(citation)).toEqual({ document: 'a.pdf', page: '3' })
    expect(citation && citationKey(citation)).toBe(citationKey({ document: 'a.pdf', url: null, page: 3, clause: null, quote: null }))
    expect(citationOf('A', { document: 'a.pdf', page: '-1' })?.page).toBeNull()
  })

  it.each<Partial<PageCitation>>([
    { label: 'Richtlinie 2 [Ausgabe 2019], Punkt 3.1 | S. 5' },
    { label: 'Plan_*a*', quote: 'ein "Fluchtweg" {1} & <2> | \\ `mehr`' },
    { label: 'Gesetz', document: null, url: 'https://example.org/a?b=1&c="2"' },
    { label: 'Zeilen', quote: 'erste Zeile\nzweite Zeile' },
  ])('is read back as it was written (%j)', (stated) => {
    const citation = { label: 'A', document: 'a.pdf', url: null, page: 3, clause: '3.1', quote: null, ...stated }
    const written = writtenCitation(citation)
    expect(written).not.toContain('\n')
    expect(citationsIn(`Vorher${written} nachher`)).toEqual([{ ...citation, quote: citation.quote?.replace('\n', ' ') ?? null }])
  })

  it('goes with the blanks before it where only the words are wanted', () => {
    const cite = ':cite[Plan]{document="a.pdf"}'
    expect(withoutCitations(`Die Breite beträgt 1,20 m ${cite}${cite}. Mehr`)).toBe('Die Breite beträgt 1,20 m. Mehr')
    expect(withCitationsNamed(`Breite 1,20 m${cite}, Höhe 2 m ${cite}.`)).toBe('Breite 1,20 m (Plan), Höhe 2 m (Plan).')
  })

  it.each([':cite[Plan, S. 3', ':cite[Plan]{document="a.pdf" quote="mindes', ':cite', ' :ci'])('leaves nothing of a citation cut in the middle (%s)', (rest) => {
    expect(withoutCutCitation(`Die Breite.${rest}`)).toBe('Die Breite.')
  })

  it('reads half a million characters without going back over them', () => {
    for (const piece of [':cite[', ':cite[a]{', ':cite[a]{quote="', '`', '[', ' ']) {
      expect(citationsIn(piece.repeat(500_000 / piece.length))).toEqual([])
      expect(withoutCitations(`:cite[${piece.repeat(500_000 / piece.length)}`)).toContain(piece)
    }
  })
})
