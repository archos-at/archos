// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { markdownInWords } from './markdown-words'

describe('markdownInWords', () => {
  it.each([
    ['## Brandschutz ##', 'Brandschutz'],
    ['Der **Fluchtweg** ist *höchstens* 40 m __lang__.', 'Der Fluchtweg ist höchstens 40 m lang.'],
    ['Siehe [Protokoll vom 3. 5.](/app/files/42?tab=a) und ![Lageplan](/x.png).', 'Siehe Protokoll vom 3. 5. und Lageplan.'],
    ['Der [Plan](/app/files/EG(1).pdf) gilt.', 'Der Plan gilt.'],
    ['- [x] Statik `beauftragt`', 'Statik beauftragt'],
    ['> Laut Bauherr ~~drei~~ vier Geschoße', 'Laut Bauherr drei vier Geschoße'],
    ['1. Aushub\n2. Fundament', '1. Aushub\n2. Fundament'],
    ['Quelle: <https://www.ris.bka.gv.at/x>', 'Quelle: https://www.ris.bka.gv.at/x'],
    ['3 \\* 4 = 12<br>gerechnet', '3 * 4 = 12 gerechnet'],
  ])('reads %j as plain words', (markdown, words) => {
    expect(markdownInWords(markdown)).toBe(words)
  })

  it('reads a table row by row, also when the passage begins inside the table', () => {
    expect(markdownInWords('| Raum | Fläche |\n| --- | ---: |\n| Büro | **12,5 m²** |')).toBe('Raum · Fläche\nBüro · 12,5 m²')
    expect(markdownInWords('| Büro | 12,5 m² |\n| Flur |  |')).toBe('Büro · 12,5 m²\nFlur')
  })

  it('leaves no mark behind where the passage was cut through one', () => {
    expect(markdownInWords('**Tragende Wände in REI 90')).toBe('Tragende Wände in REI 90')
    expect(markdownInWords('Siehe [Statik](/app/projects/9/fi')).toBe('Siehe Statik')
  })

  it('leaves the lines of a page directive out and keeps their words', () => {
    const page = [
      ':::callout{tone="warning"}',
      'Frist am **3. Mai**.',
      ':::',
      '',
      '::page[Kanalplan]{href="/app/files/7"}',
      '',
      ':person[Anna Berger]{user="user_1"} prüft.',
    ].join('\n')
    const words = markdownInWords(page)
    expect(words).toMatch(/^Frist am 3\. Mai\.\n+Kanalplan\n+@?Anna Berger prüft\.$/)
  })

  it('keeps names, figures and code as they are written', () => {
    const text = 'Datei EG_Grundriss_v2.pdf, 3 * 4 * 5 m, § 5 Abs. 2'
    expect(markdownInWords(text)).toBe(text)
    expect(markdownInWords('```\n| a | **b** |\n```')).toBe('| a | **b** |')
  })
})

describe('a passage that holds page elements', () => {
  it.each([
    [':::check\n| Fluchtweg | max. 40 m | 45 m | erfüllt |\n:::', 'Fluchtweg · max. 40 m · 45 m · erfüllt'],
    [':::details[Warum Holz-Hybrid]\nSieben Wochen kürzer\n:::', 'Warum Holz-Hybrid\nSieben Wochen kürzer'],
    ['Breite 1,20 m:cite[Plan *A*, S. 3]{document="a.pdf" quote="mind. {1,20} m"}.', 'Breite 1,20 m (Plan A, S. 3).'],
    ['Mit :person[Anna Berger]{user="u"} an :place[A] klären', 'Mit @Anna Berger an A klären'],
    ['Frist: [offen], Maßstab 1:100', 'Frist: [offen], Maßstab 1:100'],
  ])('quotes what the page says, as it says it: %j', (markdown, words) => {
    expect(markdownInWords(markdown)).toBe(words)
  })
})
