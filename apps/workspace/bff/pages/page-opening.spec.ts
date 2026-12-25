import { describe, expect, it } from 'vitest'
import { openingOf } from './page-opening'

const text = (words: string) => ({ kind: 'text', runs: [{ text: words }] })

describe('openingOf', () => {
  it('has nothing for an empty page', () => {
    expect(openingOf('\n')).toEqual([])
  })

  it('says the words of a page and never its Markdown', () => {
    expect(openingOf('## Ziele\n\n**Bereich:** Produkt, siehe [Protokoll](/app/x) und `U-Wert`\n\n> Kurz halten')).toEqual([
      { kind: 'heading', level: 2, runs: [{ text: 'Ziele' }] },
      {
        kind: 'text',
        runs: [
          { text: 'Bereich:', look: 'strong' },
          { text: ' Produkt, siehe ' },
          { text: 'Protokoll', look: 'link' },
          { text: ' und ' },
          { text: 'U-Wert', look: 'code' },
        ],
      },
      { kind: 'quote', runs: [{ text: 'Kurz halten' }] },
    ])
  })

  it('keeps a time of day and a name with a colon as they are written', () => {
    expect(openingOf('Um 14:30 bei :person[Anna Berger]{user="user_1"}, Maßstab 1:50')).toEqual([
      { kind: 'text', runs: [{ text: 'Um 14:30 bei ' }, { text: 'Anna Berger', look: 'link' }, { text: ', Maßstab 1:50' }] },
    ])
  })

  it('keeps the lines of a cell and of a line apart', () => {
    expect(openingOf('Dach<br>Nord')).toEqual([{ kind: 'text', runs: [{ text: 'Dach\nNord' }] }])
    expect(JSON.stringify(openingOf('| Raum |\n| - |\n| Aula<br>Nord |'))).not.toContain('AulaNord')
  })

  it('leaves the sources out, whose numbers mean nothing in a preview', () => {
    const cite = ':cite[Richtlinie, S. 5]{document="a.pdf" page="5" quote="mindestens {1,20} m"}'
    expect(openingOf(`Breite 1,20 m ${cite}. **Höhe**${cite} 2 m`)).toEqual([{ kind: 'text', runs: [{ text: 'Breite 1,20 m. ' }, { text: 'Höhe', look: 'strong' }, { text: ' 2 m' }] }])
  })

  it('keeps what is ticked, counted and nested in a list', () => {
    expect(openingOf('- [x] Prüfen\n- [ ] Beauftragen\n\n3. Drei\n   - Darunter')).toEqual([
      { kind: 'item', mark: 'done', depth: 0, runs: [{ text: 'Prüfen' }] },
      { kind: 'item', mark: 'open', depth: 0, runs: [{ text: 'Beauftragen' }] },
      { kind: 'item', mark: 3, depth: 0, runs: [{ text: 'Drei' }] },
      { kind: 'item', mark: 'bullet', depth: 1, runs: [{ text: 'Darunter' }] },
    ])
  })

  it('keeps callouts, toggles, columns, cards and drawings as what they are', () => {
    const page = [
      ':::callout{tone="warning"}\nNoch offen\n:::',
      ':::callout{tone="note" icon="📌"}\nAblage\n:::',
      ':::details[Warum Holz]\nzugeklappt\n:::',
      '::::columns\n:::column\nLinks\n:::\n:::column\nRechts\n:::\n::::',
      '::page[Protokoll]{href="/app/files?doc=1"}',
      '::contents',
      '```mermaid\ngraph LR\n```',
    ].join('\n\n')
    expect(openingOf(page)).toEqual([
      { kind: 'callout', tone: 'warning', icon: null, blocks: [text('Noch offen')] },
      { kind: 'callout', tone: 'note', icon: '📌', blocks: [text('Ablage')] },
      { kind: 'toggle', runs: [{ text: 'Warum Holz' }] },
      { kind: 'columns', columns: [[text('Links')], [text('Rechts')]] },
      { kind: 'card', card: 'page', title: 'Protokoll' },
      { kind: 'drawing' },
    ])
  })

  it('names the document behind a picture and leaves out one from another site', () => {
    const documentId = '00000000-0000-4000-8000-000000000001'
    expect(openingOf(`![Plan](/api/documents/${documentId}/file)\n\n![x](https://example.com/x.png)\n\n![y](//example.com/api/documents/${documentId}/file)`)).toEqual([
      { kind: 'picture', documentId },
    ])
  })

  it('cuts a table to what fits', () => {
    const row = `| ${Array.from({ length: 6 }, (_, at) => `Z${at}`).join(' | ')} |`
    const [table] = openingOf([row, '|--|--|--|--|--|--|', ...Array.from({ length: 9 }, () => row)].join('\n'))
    expect(table).toEqual({ kind: 'table', rows: Array.from({ length: 5 }, () => ['Z0', 'Z1', 'Z2', 'Z3']) })
  })

  it('ends after the first blocks of a long page', () => {
    const long = Array.from({ length: 400 }, (_, at) => `Absatz ${at} ${'wort '.repeat(80)}`).join('\n\n')
    const opening = openingOf(long)
    expect(opening.length).toBeLessThan(8)
    expect(JSON.stringify(opening).length).toBeLessThan(3_000)
  })
})
