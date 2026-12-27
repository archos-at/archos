/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { answerExportCopy } from '@/i18n/namespaces/answer-export'
import * as markdown from './markdown'
import type { DocBlock } from './blocks'

const german = translatorFor(answerExportCopy, 'de')
const english = translatorFor(answerExportCopy, 'en')
const markdownToBlocks = (text: string, t = german) => markdown.markdownToBlocks(text, t)

const runsText = (block: DocBlock): string =>
  block.kind === 'paragraph' ? block.runs.map((r) => r.text).join('') : ''

describe('markdownToBlocks — diagram fences', () => {
  it('labels a mermaid fence and keeps its source', () => {
    const blocks = markdownToBlocks('```mermaid\ngraph TD; A-->B\n```')

    expect(blocks).toHaveLength(2)
    expect(runsText(blocks[0])).toContain('Diagramm')
    expect(runsText(blocks[0])).toContain('mermaid')
    expect(runsText(blocks[1])).toBe('graph TD; A-->B')

    expect(blocks[1].kind === 'paragraph' && blocks[1].runs[0].mono).toBe(true)
    expect(blocks[0].kind === 'paragraph' && blocks[0].runs[0].mono).toBeFalsy()
  })

  it('labels a drawing in the language of the document', () => {
    const [diagram] = markdownToBlocks('```mermaid\ngraph TD; A-->B\n```', english)
    const [sketch] = markdownToBlocks('```excalidraw\n{}\n```', english)

    expect(runsText(diagram)).toBe('Diagram (mermaid) — here as source text, in the original as a drawing.')
    expect(runsText(sketch)).toMatch(/^Sketch — not reproduced in this file\./)
  })

  it('is not fooled by case or padding in the fence info string', () => {
    const blocks = markdownToBlocks('```  MERMAID  \ngraph TD; A-->B\n```')
    expect(blocks).toHaveLength(2)
    expect(runsText(blocks[0])).toContain('Diagramm')
  })

  it('treats a bare fence as code, not as a drawing', () => {
    const blocks = markdownToBlocks('```\nplain\n```')
    expect(blocks).toHaveLength(1)
  })
})

describe('markdownToBlocks — the answer dialect', () => {
  it('prints a check as its table, a details block open, and an energy class as its letter', () => {
    const blocks = markdownToBlocks(
      [
        ':::check',
        '| Anforderung | Ist | Soll |',
        '|---|---|---|',
        '| Trittschall | 57 dB | ≥ 55 dB |',
        ':::',
        '',
        ':::details[Herleitung]',
        'Klasse :energy-class[B] laut Energieausweis.',
        ':::',
      ].join('\n')
    )
    expect(blocks[0]).toMatchObject({ kind: 'table', head: ['Anforderung', 'Ist', 'Soll'] })
    const text = blocks.map((block) => (block.kind === 'paragraph' ? block.runs.map((run) => run.text).join('') : '')).join('\n')
    expect(text).toContain('Herleitung')
    expect(text).toContain('Klasse B laut Energieausweis.')
    expect(text).not.toContain(':::')
  })
})

describe('markdownToBlocks — lists', () => {
  const points = (text: string) => {
    const [list, ...rest] = markdownToBlocks(text)
    if (list?.kind !== 'bullets' || rest.length > 0) throw new Error('expected one list')
    return list.items.map((runs, at) => `${'>'.repeat(list.levels?.[at] ?? 0)}${runs.map((run) => run.text).join('')}`)
  }

  it('keeps a nested point under the point it belongs to', () => {
    expect(points('1. Fluchtweg\n   - max. 40 m\n     - ab der Tür\n   - Tür 90 cm\n2. Brandabschnitt\n   - max. 1200 m2')).toEqual([
      '1. Fluchtweg',
      '>max. 40 m',
      '>>ab der Tür',
      '>Tür 90 cm',
      '2. Brandabschnitt',
      '>max. 1200 m2',
    ])
  })

  it('sets a further paragraph of a point on its own line, and a box beside its words', () => {
    expect(points('- Fluchtweg\n\n  gemessen ab der Tür\n- [ ] Plan prüfen')).toEqual(['Fluchtweg\ngemessen ab der Tür', '[ ] Plan prüfen'])
  })
})

describe('markdownToBlocks — notation inside a line', () => {
  it('prints a heading and a table head without the marks of their emphasis', () => {
    const [heading, table] = markdownToBlocks('### **Fazit** zu [Punkt *5*](https://example.test/5)\n\n| **Anforderung** | Fläche m<sup>2</sup> |\n|---|---|\n| a | b |')

    expect(heading).toEqual({ kind: 'heading', level: 3, text: 'Fazit zu Punkt 5 (https://example.test/5)' })
    expect(table).toMatchObject({ kind: 'table', head: ['Anforderung', 'Fläche m²'] })
  })

  it.each([
    ['Weg<br>innen<br/>außen', 'Weg\ninnen\naußen'],
    ['40 m<sup>2</sup> und 10<sup>-6</sup>, CO<sub>2</sub> und R<sub>w</sub>', '40 m² und 10⁻⁶, CO₂ und Rw'],
    ['laut Bescheid<sup>[1]</sup>', 'laut Bescheid[1]'],
    ['A &amp; B &ge; 5&nbsp;m &#167; 3 &unbekannt; `&amp;` \\&amp;', 'A & B ≥ 5\u00a0m § 3 &unbekannt; &amp; &amp;'],
    ['der Wert <Name> bleibt', 'der Wert <Name> bleibt'],
  ])('prints %s as words', (written, printed) => {
    expect(runsText(markdownToBlocks(written)[0])).toBe(printed)
  })
})
