import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { FETCHED_EVERY_BLOCK } from '../fetched-page.fixtures'
import { iconOfFetched, takeOverPage } from '../fetched-page'
import { openPointsOn, pageOnPaper, picturesOn, type PageOnPaper } from './paper'

const KNOWN = '11111111-0000-4000-8000-000000000000'
const PLAN = '22222222-0000-4000-8000-000000000000'
const PHOTO = '33333333-0000-4000-8000-000000000000'
const OUT_OF_REACH = '44444444-0000-4000-8000-000000000000'
const PROJECT = '55555555-0000-4000-8000-000000000000'
const linkTo = (id: string): string => `/app/projects/p?doc=${id}`
const PICTURE = { bytes: new Uint8Array([1, 2, 3]), width: 1464, height: 732 }

const page = (markdown: string, more: Partial<PageOnPaper> = {}): PageOnPaper => ({
  title: 'Jour fixe',
  icon: null,
  markdown,
  inside: [],
  named: new Map([
    [KNOWN, { title: 'Abdichtung', icon: '💧', isFile: false }],
    [PLAN, { title: 'Grundriss.pdf', icon: null, isFile: true }],
  ]),
  pictures: new Map(),
  openPoints: new Map(),
  sources: new Map(),
  words: {
    untitled: 'Unbenannt',
    file: 'Datei',
    gone: 'nicht verfügbar',
    awaited: 'Fehlt noch',
    inside: 'Seiten darin',
    sources: 'Quellen',
    diagram: 'Diagramm',
    openPoints: 'Offene Punkte',
    noOpenPoints: 'Nichts ist offen',
    openPointsFailed: 'Nicht geladen',
  },
  ...more,
})

const partsOf = (of: PageOnPaper): Record<string, Uint8Array> => unzipSync(pageOnPaper(of))
const bodyOf = (of: PageOnPaper): string => strFromU8(partsOf(of)['word/document.xml'] as Uint8Array)
const unescaped = (xml: string): string => xml.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
const linesOf = (of: PageOnPaper): string[] =>
  bodyOf(of)
    .split('</w:p>')
    .map((xml) => unescaped([...xml.matchAll(/<w:t [^>]*>([^<]*)<\/w:t>|<w:br\/>/g)].map(([, text]) => text ?? '\n').join('')))
    .filter((text) => text.trim() !== '')
const shown = (markdown: string, more?: Partial<PageOnPaper>): string[] => linesOf(page(markdown, more)).slice(1)
const runWith = (xml: string, text: string): string => xml.split('<w:r>').find((run) => run.includes(`>${text}<`)) ?? ''
const signsIn = (of: PageOnPaper): string[] => Object.entries(partsOf(of)).flatMap(([path, bytes]) => (path.endsWith('.svg') ? [strFromU8(bytes)] : []))

describe('a page on paper', () => {
  it('starts with its icon and its title, as on screen', () => {
    expect(linesOf(page('Text', { icon: '🧪' }))).toEqual(['🧪', 'Jour fixe', 'Text'])
    expect(linesOf(page('', { title: '' }))).toEqual(['Unbenannt'])
  })

  it('shows every block of a page and never the marks it is written with', () => {
    const { content } = takeOverPage(FETCHED_EVERY_BLOCK, 'Jeder Block')
    const text = linesOf(page(content, { icon: iconOfFetched(FETCHED_EVERY_BLOCK) })).join('\n')

    for (const said of ['Erster Punkt', 'Hinweis in der Spalte', 'Rechts', 'Aufklappbare Überschrift', 'Inhalt des zweiten Reiters', 'Grundriss EG', 'Ein Zitat\nüber zwei Zeilen', 'Letzte Zeile']) {
      expect(text).toContain(said)
    }
    expect(text).not.toMatch(/:::|\*\*|~~|\]\(|\| ---|<!--|\[x\]/)
  })

  it('writes strong, slanted, struck and code as looks, a person as a name and a comment not at all', () => {
    const markdown = '**fett** *schräg* ~~weg~~ `a|b` :person[Anna Erste]{user="user_1"} <!-- nur für uns --> Haus:Nord, 10:30'
    const xml = bodyOf(page(markdown))

    expect(shown(markdown)).toEqual(['fett schräg weg a|b @Anna Erste  Haus:Nord, 10:30'])
    expect(runWith(xml, 'fett')).toContain('General Sans Medium')
    expect(runWith(xml, 'schräg')).toContain('<w:i/>')
    expect(runWith(xml, 'weg')).toContain('<w:strike/>')
    expect(runWith(xml, 'a|b')).toContain('Source Code Pro')
    expect(runWith(xml, '@Anna Erste')).toContain('<w:shd ')
  })

  it('gives an emoji its own font and leaves digits and signs in the text’s', () => {
    const xml = bodyOf(page('Fest 🎉 am 24. ©'))

    expect(runWith(xml, '🎉')).toContain('Noto Color Emoji')
    expect(xml.match(/Noto Color Emoji"\/>/g)).toHaveLength(1)
  })

  it('names what a link leads to by its title now, and says where it cannot be opened', () => {
    expect(shown(`Siehe [Alt](${linkTo(KNOWN)}) und [Weg](${linkTo(OUT_OF_REACH)})`)).toEqual(['Siehe 💧\u00a0Abdichtung und \u00a0Weg'])
    expect(shown(`::page[Alt]{href="${linkTo(KNOWN)}"}\n\n::page[Weg]{href="${linkTo(OUT_OF_REACH)}"}`)).toEqual(['💧\u00a0\u00a0Abdichtung', '\u00a0\u00a0Weg   nicht verfügbar'])
    expect(shown(`::file[Plan]{href="${linkTo(PLAN)}"}\n\n::file[Weg.pdf]{href="${linkTo(OUT_OF_REACH)}"}`)).toEqual(['Grundriss.pdf', 'Datei', 'Weg.pdf', 'nicht verfügbar'])
  })

  it('keeps the place of a file that is still missing, in a dashed box', () => {
    expect(shown('::file[Statik.pdf]')).toEqual(['Statik.pdf', 'Fehlt noch'])
    expect(bodyOf(page('::file[Statik.pdf]'))).toContain('w:val="dashed"')
  })

  it('ticks what is done and leaves the box of what is open empty, also where nothing is written yet', () => {
    const [ticked] = signsIn(page('- [x] fertig'))
    const [unticked] = signsIn(page('- [ ] offen'))

    expect(ticked).not.toBe(unticked)
    expect(signsIn(page('- [ ]'))).toEqual([unticked])
    expect(shown('- [ ]')).toEqual([])
    expect(runWith(bodyOf(page('- [x] fertig')), 'fertig')).toContain('<w:strike/>')
  })

  it('counts on from the first number and steps lists in by their depth', () => {
    expect(shown('3. drei\n4. vier\n   - tiefer\n     - noch tiefer')).toEqual(['3.drei', '4.vier', '•tiefer', '•noch tiefer'])
  })

  it('unfolds a toggle, one that is a heading at its size, and lists both kinds of headings in the contents', () => {
    const markdown = '::contents\n\n# Groß\n\n:::details[Mittel]{level="2"}\nDarin\n:::\n\n:::details[Klein]\nAuch da\n:::'

    expect(shown(markdown)).toEqual(['Groß', 'Mittel', 'Groß', 'Mittel', 'Darin', 'Klein', 'Auch da'])
    expect(bodyOf(page(':::details[Mittel]{level="2"}\nDarin\n:::'))).toContain('<w:sz w:val="30"/>')
  })

  it('gives a callout its own emoji or the sign of its tone, also one written the GitHub way', () => {
    const own = page(':::callout{tone="tip" icon="📌"}\nMerke\n:::')
    const github = page('> [!CAUTION]\n> Achtung')

    expect(linesOf(own)).toContain('📌')
    expect(signsIn(own)).toEqual([])
    expect(signsIn(github)).toEqual(signsIn(page(':::callout{tone="warning"}\nAchtung\n:::')))
    expect(shown('> [!CAUTION]\n> Achtung')).toEqual(['Achtung'])
  })

  it('sets a table to the widths and sides a person gave it, its head on every sheet', () => {
    const table = (first: number): string => `| Raum | Fläche |\n| ${'-'.repeat(first)} | ${'-'.repeat(99 - first)}: |\n| Bad | 6 |`
    const widths = (markdown: string): string[] => [...bodyOf(page(markdown)).matchAll(/<w:gridCol w:w="(\d+)"/g)].map(([, width]) => width as string)

    expect(widths(table(25))).toEqual(['2745', '8235'])
    expect(widths('| a | b |\n| --- | --- |\n| 1 | 2 |')).toEqual(['5490', '5490'])
    expect(bodyOf(page(table(25)))).toContain('<w:tblHeader/>')
    expect(bodyOf(page(table(25)))).toContain('<w:jc w:val="right"/>')
  })

  it('puts columns side by side', () => {
    const markdown = '::::columns\n:::column\nLinks\n:::\n:::column\nRechts\n:::\n::::'

    expect(shown(markdown)).toEqual(['Links', 'Rechts'])
    expect(bodyOf(page(markdown)).match(/<w:tbl>/g)).toHaveLength(1)
  })

  it('shows a sketch as the picture it was saved as, with its caption', () => {
    const markdown = `![Hof, nicht maßstäblich](/api/documents/${PHOTO}/file "sketch")`

    expect(picturesOn(markdown)).toEqual([PHOTO])
    const sheet = page(markdown, { pictures: new Map([[PHOTO, PICTURE]]) })
    expect(partsOf(sheet)['word/media/1.jpeg']).toEqual(PICTURE.bytes)
    expect(linesOf(sheet).slice(1)).toEqual(['Hof, nicht maßstäblich'])
  })

  it('shows a picture it was given no wider than the page, and one it was not by its words', () => {
    const markdown = `![Foto](/api/documents/${PHOTO}/file)\n\n![Fremd](https://example.com/x.png)`
    const pictures = new Map([[PHOTO, PICTURE]])

    expect(picturesOn(markdown)).toEqual([PHOTO])
    expect(partsOf(page(markdown, { pictures }))['word/media/1.jpeg']).toEqual(PICTURE.bytes)
    expect(bodyOf(page(markdown, { pictures }))).toContain(`<wp:extent cx="${732 * 9525}" cy="${366 * 9525}"/>`)
    expect(shown(markdown)).toEqual(['Foto', 'Fremd'])
  })

  it('lists what is open in a project, that nothing is, or that it could not be read', () => {
    const markdown = `::open-points{project="${PROJECT}"}`
    const open = [{ text: 'Attika', who: 'Anna', due: 'bis 15.1.' }]

    expect(openPointsOn(markdown)).toEqual([PROJECT])
    expect(shown(markdown, { openPoints: new Map([[PROJECT, open]]) })).toEqual(['Offene Punkte', 'Attika   Anna · bis 15.1.'])
    expect(shown(markdown, { openPoints: new Map([[PROJECT, []]]) })).toEqual(['Offene Punkte', 'Nichts ist offen'])
    expect(shown(markdown, { openPoints: new Map([[PROJECT, null]]) })).toEqual(['Offene Punkte', 'Nicht geladen'])
  })

  it('names a drawn diagram, with its source where that reads, and ends with the pages inside', () => {
    expect(shown('```mermaid\nA --> B\n```')).toEqual(['Diagramm', 'A --> B'])
    expect(shown('```excalidraw\n{"elements":[]}\n```')).toEqual(['Diagramm'])
    expect(shown('Text', { inside: [{ title: 'Nachtrag', icon: null, isFile: false }] })).toEqual(['Text', 'Seiten darin', '\u00a0\u00a0Nachtrag'])
  })

  it('gives each source a raised number and lists them at the end, by document', () => {
    const cite = (label: string, attributes: string): string => `:cite[${label}]{${attributes}}`
    const guide = cite('Richtlinie, S. 5', 'document="a.pdf" page="5"')
    const other = cite('Richtlinie, S. 7', 'document="a.pdf" page="7"')
    const law = cite('§ 88', 'url="https://example.org/a?b=1&amp;c=2" quote="Bauwerke"')
    const sources = new Map([
      [JSON.stringify(['a.pdf', 5, null, null]), { title: 'Richtlinie Brandschutz', place: 'S. 5', url: 'https://example.org/richtlinie.pdf' }],
      [JSON.stringify(['a.pdf', 7, null, null]), { title: 'Richtlinie Brandschutz', place: 'S. 7', url: 'https://example.org/richtlinie.pdf' }],
    ])
    const of = page(`## Breite ${guide}\n\n1,20 m ${guide}${law}, 2 m${other}.\n\n::contents`, { sources })
    const xml = bodyOf(of)

    expect(linesOf(of).slice(1)).toEqual(['Breite1', '1,20 m1, 2, 2 m3.', 'Breite', 'Quellen', 'Richtlinie Brandschutz', '1S. 5', '3S. 7', '2§ 88'])
    expect(runWith(xml, ', 2')).toContain('<w:vertAlign w:val="superscript"/>')
    expect(unescaped(strFromU8(partsOf(of)['word/_rels/document.xml.rels'] as Uint8Array))).toMatch(/Target="https:\/\/example\.org\/richtlinie\.pdf" TargetMode="External".*Target="https:\/\/example\.org\/a\?b=1&c=2" TargetMode="External"/)
  })

  it('is the same file for the same page, so it is converted once', () => {
    const markdown = '# Titel\n\n- [x] fertig\n\n:::callout\nHinweis\n:::'
    expect(pageOnPaper(page(markdown))).toEqual(pageOnPaper(page(markdown)))
  })
})
