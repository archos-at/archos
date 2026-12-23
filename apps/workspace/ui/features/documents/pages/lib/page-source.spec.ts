import { getSchema } from '@tiptap/core'
import { Node as PageNode } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'
import { isDelimiterRow } from '@/lib/text/markdown-table'
import { PageText, pageContent, readPageSource } from './page-source'
import { PAGE_SCHEMA } from './page-schema'

const schema = getSchema(PAGE_SCHEMA)

function open(markdown: string) {
  const source = readPageSource(markdown)
  const page = PageNode.fromJSON(schema, pageContent(source))
  page.check()
  const text = new PageText()
  text.remember(page, source)
  return { source, page, text }
}

const rewritten = (markdown: string): string => new PageText().write(open(markdown).page)

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const HREF = `/app/projects/p1/files?doc=${ID}`

const CASES: Record<string, string> = {
  text: 'Ein Absatz mit *Betonung*, **Fettem**, ~~Gestrichenem~~, `Code` und [Verweis](https://example.at "Titel").',
  'marks inside marks': '**fett mit `Code` und *kursiv***',
  headings: '# Eins\n\n## Zwei\n\n### Drei',
  'a hard break': 'Zeile eins\\\nZeile zwei',
  'an empty line kept': 'Oben\n\n\u00a0\n\nUnten',
  lists: '- eins\n- zwei\n  - innen\n\n1. erst\n2. dann',
  'to-dos': '- [ ] offen\n- [x] fertig\n  - [ ] darunter',
  'a box written out': '- \\[ ]',
  'a quote': '> Zitat\n>\n> zweiter Absatz',
  'a table': '| Bauteil | U-Wert |\n| - | -: |\n| Dach | 0,15 |\n| Wand | 0,20 |',
  code: '```ts title="a"\nconst a = 1\n```',
  'a line': 'a\n\n---\n\nb',
  'an image': '![Ansicht](/api/documents/x/image "Süd")',
  'a callout with its own emoji': ':::callout{tone="note" icon="📌"}\nAblage\n:::',
  'a callout': ':::callout{tone="warning"}\nFrist **beachten**\n\n- eins\n:::',
  'a toggle': ':::details[Mehr dazu]\nInhalt\n\n- eins\n:::',
  'a heading that folds away': ':::details[Dach]{level="2"}\nInhalt\n:::',
  'the place of a file still missing': '::file[Grundriss \\[EG\\].pdf]',
  columns: '::::columns\n:::column\nlinks\n:::\n\n:::column\nrechts\n:::\n::::',
  'a check': ':::check[Fluchtweg]\n| Anforderung | Soll | Ist | Status |\n| - | - | - | - |\n| Länge | max. 40 m | 38 m | erfüllt |\n:::',
  'page and file cards': `::page[Brandschutz]{href="${HREF}"}\n\n::file[Plan EG.pdf]{href="${HREF}"}`,
  'contents and open points': '::contents\n\n::open-points[Schule]{project="p1"}',
  'a link to a page': `Siehe [Brandschutz](${HREF}) dort`,
  'a person': 'Frag :person[Anna Maier]{user="user_1"} dazu',
  'inline math': 'Fläche $a \\cdot b$ gesamt',
  'sources behind their words': `Die Wand trägt:cite[Statik, S. 4]{document="${ID}" page="4" quote="Die Wand trägt."}:cite[Merkblatt]{url="https://example.at/merkblatt"}.`,
}

describe('a page as blocks', () => {
  it.each(Object.entries(CASES))('writes %s the way it reads it', (_name, markdown) => {
    expect(rewritten(`${markdown}\n`)).toBe(`${markdown}\n`)
    expect(open(markdown).source.blocks.filter(({ content }) => content.type === 'source')).toEqual([])
  })

  const KEPT = [
    '<!-- Notiz -->\n\nText mit <b>HTML</b> und [^1]\n\n[^1]: Fußnote\n',
    '---\ntitle: x\n---\n\n* Stern\n* Liste\n\n\n\nZu viele Zeilen\n',
    'Setext\n===\n\n    eingerückter Code\n\n<details><summary>a</summary>b</details>',
    '[ref][a] und *so*, _so_ \n\n[a]: https://example.at\n',
    '```mermaid\ngraph TD; A-->B\n```\n\n$$\nx^2\n$$\n',
    '\n\n  Text mit Einzug\r\n\r\nWindows\r\n',
    '- [ ] offen\n- ohne Kästchen\n',
    '> [!NOTE]\n> Hinweis\n',
    '1\\. kein Punkt\n\n:::unbekannt\nx\n:::\n',
    '|a|b|\n|-|-|\n|1|2|',
    '\n',
    '',
  ]

  it.each(KEPT)('leaves %j as it is while nobody edits it', (markdown) => {
    const { page, text } = open(markdown)
    expect(text.write(page)).toBe(markdown === '' || markdown.trim() === '' ? '\n' : markdown.endsWith('\n') ? markdown : `${markdown}\n`)
  })

  it.each([
    ['one after the other', '- eins\n- [ ] offen\n- [x] fertig\n- zwei\n', ['bulletList', 'taskList', 'bulletList']],
    ['with a line between them', '- eins\n\n- [ ] offen\n', ['bulletList', 'taskList']],
  ])('has a list of points and a list of tasks where both follow each other, %s', (_name, markdown, lists) => {
    const { page, text } = open(markdown)
    expect(page.children.map((node) => node.type.name)).toEqual(lists)
    expect(text.write(page)).toBe(markdown)
    expect(open(rewritten(markdown)).page.eq(page)).toBe(true)
  })

  it('has them apart inside a point and inside a frame too', () => {
    const markdown = '- eins\n  - innen\n  - [ ] offen\n\n:::details[Mehr]\n- a\n- [x] b\n:::\n'
    const types = (node: PageNode): string[] => [node.type.name, ...node.children.flatMap(types)]
    expect(types(open(markdown).page).filter((type) => type === 'taskList' || type === 'source')).toEqual(['taskList', 'taskList'])
    expect(open(rewritten(markdown)).page.eq(open(markdown).page)).toBe(true)
  })

  it.each(['---', '| A | B |\n| - | - |\n| c | d |', '![Foto](/api/documents/x/file)', '> Zitat', ':::callout{tone="note"}\nHinweis\n:::', '```mermaid\ngraph TD\n```', '$$\nE\n$$', '::contents'])(
    'reads back a point that holds %j below another block',
    (markdown) => {
      const held = open(markdown).page.firstChild as PageNode
      const { listItem, taskItem, paragraph, bulletList, taskList, horizontalRule, blockquote } = schema.nodes
      const line = paragraph.create(null, schema.text('Punkt'))
      for (const above of [[line], [line, bulletList.create(null, listItem.create(null, line))], [line, blockquote.create(null, line)], [line, horizontalRule.create()]]) {
        const page = schema.nodes.doc.create(null, [bulletList.create(null, listItem.create(null, [...above, held])), taskList.create(null, taskItem.create({ checked: true }, [...above, held]))])
        expect(open(new PageText().write(page)).page.toJSON()).toEqual(page.toJSON())
      }
    }
  )

  it('reads a box without words as a task', () => {
    const { page } = open('- [ ] \n- [x]\n- [ ] Statik\n')
    expect(page.firstChild?.type.name).toBe('taskList')
    expect(page.firstChild?.children.map((item) => [item.attrs.checked, item.textContent])).toEqual([[false, ''], [true, ''], [false, 'Statik']])
  })

  it('rewrites only the block that changed', () => {
    const markdown = '* Stern\n* Liste\n\n\n_alt_ Text\n\n<div>roh</div>\n\n[^1]: Fuß\n'
    const { page, text } = open(markdown)
    const changed = page.type.create(null, page.children.map((node, at) => (at === 1 ? schema.nodes.paragraph.create(null, schema.text('neu')) : node)))
    expect(text.write(changed)).toBe('* Stern\n* Liste\n\nneu\n\n<div>roh</div>\n\n[^1]: Fuß\n')
  })

  it('keeps two lists apart that stand next to each other', () => {
    const list = (word: string) => schema.nodes.bulletList.create(null, schema.nodes.listItem.create(null, schema.nodes.paragraph.create(null, schema.text(word))))
    const page = schema.nodes.doc.create(null, [list('a'), list('b')])
    const written = new PageText().write(page)
    expect(open(written).page.childCount).toBe(2)
  })

  it('puts the space of a marked word outside the mark', () => {
    const bold = [schema.marks.bold.create()]
    const page = schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, [schema.text('ein '), schema.text(' fett ', bold), schema.text('Wort')]))
    expect(new PageText().write(page)).toBe('ein  **fett** Wort\n')
  })

  it('takes what looks like syntax for the words a person typed', () => {
    const typed = ['# keine Überschrift', '- kein Punkt', '1. keine Zahl', 'Zeit:Uhr und *so*', '5 $ und 6 $', '<b>', ':::check', '[a](b)', '| a |']
    const page = schema.nodes.doc.create(null, typed.map((words) => schema.nodes.paragraph.create(null, schema.text(words))))
    const again = open(new PageText().write(page)).page
    expect(again.children.map((node) => [node.type.name, node.textContent])).toEqual(typed.map((words) => ['paragraph', words]))
  })
})

describe('a table', () => {
  const cell = (text: string, spans: { colspan?: number; rowspan?: number } = {}) => ({ type: 'tableCell', attrs: spans, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
  const row = (...content: ReturnType<typeof cell>[]) => ({ type: 'tableRow', content })

  it('pasted with joined cells keeps every column under its own', () => {
    const page = schema.nodeFromJSON({
      type: 'doc',
      content: [{ type: 'table', content: [row(cell('Bauteil', { colspan: 2 }), cell('U-Wert')), row(cell('Dach', { rowspan: 2 }), cell('innen'), cell('0,15')), row(cell('außen'), cell('0,11'))] }],
    })
    expect(new PageText().write(page).trimEnd().replace(/ +/g, ' ')).toBe('| Bauteil | | U-Wert |\n| - | - | - |\n| Dach | innen | 0,15 |\n| | außen | 0,11 |')
  })
})

describe('the column widths of a table', () => {
  const lines = (...lengths: number[]): string => `| ${lengths.map((length) => '-'.repeat(length)).join(' | ')} |`
  const widthsIn = (markdown: string): unknown[] => {
    const widths: unknown[] = []
    open(markdown).page.descendants(({ type, attrs }) => {
      if (type.name === 'tableHeader' || type.name === 'tableCell') widths.push(attrs.colwidth)
    })
    return widths
  }
  const WIDE = `| Bauteil | U-Wert |\n${lines(70, 30)}\n| Dach | 0,15 |`

  it.each([
    ['on its own', WIDE],
    ['with aligned columns', `| a | b | c |\n| :${'-'.repeat(48)}: | ${'-'.repeat(29)}: | :${'-'.repeat(19)} |\n| 1 | 2 | 3 |`],
    ['in a callout', `:::callout{tone="tip"}\n${WIDE}\n:::`],
    ['in a quote', `> ${WIDE.replaceAll('\n', '\n> ')}`],
    ['in a list', `- Punkt\n  ${WIDE.replaceAll('\n', '\n  ')}`],
  ])('come back the way they were saved: %s', (_name, markdown) => {
    expect(rewritten(markdown).trimEnd()).toBe(markdown)
    expect(widthsIn(markdown)).not.toContain(null)
  })

  it('stand in a row every other reader takes for the line under the header', () => {
    expect(isDelimiterRow(lines(70, 30))).toBe(true)
    expect(open(WIDE).page.textContent).toBe('BauteilU-WertDach0,15')
  })

  it.each([
    ['short marks', lines(3, 3)],
    ['marks as long as the words', lines(7, 6)],
    ['one column', lines(100)],
    ['marks without spaces', `|${'-'.repeat(50)}|${'-'.repeat(50)}|`],
    ['a column too narrow to hold', lines(98, 2)],
  ])('are not read out of %s', (_name, row) => {
    const columns = row.split('|').length - 2
    const header = `|${' a |'.repeat(columns)}`
    expect(new Set(widthsIn(`${header}\n${row}\n${header}`))).toEqual(new Set([null]))
  })

  it('stay under their own columns when cells are joined', () => {
    const page = schema.nodeFromJSON({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [{ type: 'tableHeader', attrs: { colspan: 2, colwidth: [100, 300] }, content: [{ type: 'paragraph' }] }, { type: 'tableHeader', attrs: { colwidth: [100] }, content: [{ type: 'paragraph' }] }] },
          ],
        },
      ],
    })
    expect(new PageText().write(page)).toContain(lines(20, 60, 20))
  })
})

describe('spaces at the edge of a line', () => {
  it('are not stored, and a line of nothing but spaces stays an empty line', () => {
    const page = PageNode.fromJSON(schema, {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: ' Hallo ' }] },
        { type: 'paragraph', content: [{ type: 'text', text: '  ' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Ende', marks: [{ type: 'bold' }] }, { type: 'text', text: ' ' }] },
      ],
    })
    expect(new PageText().write(page)).toBe('Hallo\n\n\u00a0\n\n**Ende**\n')
  })
})

describe('a long or deeply nested page', () => {
  const callout = (words: string) => `:::callout{tone="tip"}\n${words}\n:::`

  it('keeps every element, however many there are', () => {
    const { page } = open(Array.from({ length: 70 }, (_, at) => callout(`Hinweis ${at}`)).join('\n\n'))
    expect(page.children.filter((node) => node.type.name === 'callout')).toHaveLength(70)
  })

  it('keeps every frame, however deep it stands', () => {
    const markdown = '::::::columns\n:::::column\n::::details[Außen]\n:::callout{tone="tip"}\n:::details[Innen]\ntief\n:::\n:::\n::::\n:::::\n:::::column\nrechts\n:::::\n::::::\n'
    const names: string[] = []
    open(markdown).page.descendants((node) => void names.push(node.type.name))
    expect(names.filter((name) => name === 'toggle')).toHaveLength(2)
    expect(names).toContain('callout')
  })
})

describe('a name with a colon in it', () => {
  it.each([
    ['a page card', '::page[Grundriss EG:Nord 10:30]{href="/app/library?doc=00000000-0000-4000-8000-000000000011"}', 'Grundriss EG:Nord 10:30'],
    ['a person', 'Frag :person[Team:Nord]{user="user_nord"}.', 'Team:Nord'],
    ['a toggle', ':::details[Besprechung 10:30]\ntief\n:::', 'Besprechung 10:30'],
  ])('is whole in %s, and written back', (_what, markdown, name) => {
    const { page } = open(markdown)
    expect(JSON.stringify(page.toJSON())).toContain(name)
    const again = open(new PageText().write(page)).page
    expect(again.toJSON()).toEqual(page.toJSON())
  })
})
