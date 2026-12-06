import { describe, expect, it } from 'vitest'
import { buildCitationModel, CitationAccumulator, type CitedDocument } from './citations'
import type { CitationSource } from '../types'
import { viewCardLabels } from '@/lib/text/card-markers'
import {
  answerMarkdown,
  answerMarkdownWithSources,
  hasCopyableSources,
  sourcesMarkdown,
  stripCardMarkers,
} from './answer-markdown'

const labels = {
  heading: 'Quellen',
  untitled: 'Quelle ohne Titel',
}

const source = (overrides: Partial<CitationSource> & { id: string }): CitationSource => ({
  content: '',
  timestamp: new Date('2026-08-18T09:00:00Z'),
  ...overrides,
})

const oib: CitationSource = source({
  id: 'c1',
  title: 'OIB-Richtlinie 2 – Brandschutz, Ausgabe Mai 2023',
  fileName: 'oib-rl_2_ausgabe_mai_2023.pdf',
  citationKey: 'oib-rl_2_ausgabe_mai_2023.pdf, p.18',
  collection: 'base_corpus',
  kind: 'building_law',
  origin: 'kb',
  page: 18,
  number: 1,
  isCited: true,
})

const ris: CitationSource = source({
  id: 'c2',
  title: 'Wiener Bauordnung § 87',
  url: 'https://www.ris.bka.gv.at/wiener-bauordnung',
  kind: 'building_law',
  origin: 'ris',
  number: 2,
  isCited: true,
})

describe('stripCardMarkers', () => {
  it('takes a marker line out without leaving a hole behind it', () => {
    const out = stripCardMarkers('Erster Absatz.\n\n[[card:1]]\n\nZweiter Absatz.')
    expect(out).toBe('Erster Absatz.\n\nZweiter Absatz.')
  })

  it('cuts a mid-sentence marker out of the sentence', () => {
    expect(stripCardMarkers('Die Höhe [[card:2]] ist maßgeblich.')).toBe(
      'Die Höhe  ist maßgeblich.'
    )
  })

  it('takes a placed [[callout]] marker with it, line and all', () => {
    expect(stripCardMarkers('Erster Absatz.\n\n[[callout]]\n\nZweiter Absatz.')).toBe(
      'Erster Absatz.\n\nZweiter Absatz.'
    )
  })

  it('puts a placed view’s title where the view stood, once, and drops other cards’ markers', () => {
    const cards = [
      { type: 'document_draft', title: 'Flächen je Geschoss', path: '/drafts/a.html', version: 1, view: true },
      { type: 'formula', title: 'Formel' },
    ]
    const md = 'Vorher.\n\n[[card:1]]\n\nDanach.\n\n[[card:2]]\n\n[[card:1]]\n\n[[card:7]]\n\nEnde.'
    expect(stripCardMarkers(md, viewCardLabels(cards))).toBe(
      'Vorher.\n\n*Flächen je Geschoss*\n\nDanach.\n\nEnde.'
    )
  })

  it('strips every marker in a row of lines, not every other one', () => {
    expect(stripCardMarkers('A [[card:1]]\nB [[card:2]]\nC [[card:3]]')).toBe('A\nB\nC')
  })

  it('leaves an answer without markers byte-identical apart from trimming', () => {
    const md = '## Ergebnis\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n**Fett** und [1].'
    expect(stripCardMarkers(md)).toBe(md)
  })
})

describe('answerMarkdown', () => {
  it('keeps the citation numbering, the table and the emphasis', () => {
    const content =
      'Die Fluchtweglänge ist auf **40 m** begrenzt [1].\n\n' +
      '| Gebäudeklasse | Länge |\n| --- | --- |\n| GK 4 | 40 m |\n\n' +
      '## Quellen\n\n1. OIB-Richtlinie 2, S. 18'
    expect(answerMarkdown(content)).toBe(content)
  })

  it('replaces the written sources section with the list the metadata resolves', () => {
    const documents = buildCitationModel({ citations: [oib] })
    const out = answerMarkdown('Antwort [1].\n\n## Quellen\n\n1. [KB] oib-rl_2_ausgabe_mai_2023.pdf, p.18', undefined, undefined, {
      documents,
      labels,
    })
    expect(out).toBe(
      'Antwort [1].\n\n## Quellen\n\n[1] OIB-Richtlinie 2 – Brandschutz, Ausgabe Mai 2023, S. 18 (Österreichisches Institut für Bautechnik, Wien).'
    )
  })

  it('carries the answer’s own written sources section along', () => {
    expect(answerMarkdown('Antwort.\n\n[[card:1]]\n\n## Quellen\n\n1. OIB-RL 2')).toBe(
      'Antwort.\n\n## Quellen\n\n1. OIB-RL 2'
    )
  })
})

describe('sourcesMarkdown', () => {
  it('writes out one numbered line per [N], with page and link', () => {
    const documents = buildCitationModel({ citations: [oib, ris] })
    const out = sourcesMarkdown(documents, labels)

    expect(out).toContain('## Quellen')
    expect(out).toContain('[1] OIB-Richtlinie 2 – Brandschutz, Ausgabe Mai 2023, S. 18')
    expect(out).not.toContain('oib-rl_2_ausgabe_mai_2023.pdf')
    expect(out).toMatch(/\[2\] Wiener Bauordnung § 87.* — https:\/\/www\.ris\.bka\.gv\.at\/wiener-bauordnung/)
  })

  it('numbers by the marker the prose wrote, not by list position', () => {
    const documents = buildCitationModel({
      citations: [source({ ...ris, number: 7 }), source({ ...oib, number: 3 })],
    })
    const lines = sourcesMarkdown(documents, labels)
      .split('\n')
      .filter((l) => l.startsWith('['))

    expect(lines[0]).toMatch(/^\[3\] OIB-Richtlinie 2/)
    expect(lines[1]).toMatch(/^\[7\] Wiener Bauordnung/)
  })

  it('lists a source the answer leaned on without numbering as a bullet', () => {
    const accumulator = new CitationAccumulator()
    accumulator.add({ identity: { label: 'Wiener Bauordnung § 87' }, title: 'Wiener Bauordnung § 87' })
    const documents = accumulator.build()

    expect(hasCopyableSources(documents)).toBe(true)
    expect(sourcesMarkdown(documents, labels)).toContain('- Wiener Bauordnung')
  })

  it('is empty — and reports itself empty — for an answer with no sources', () => {
    const documents: CitedDocument[] = []
    expect(hasCopyableSources(documents)).toBe(false)
    expect(sourcesMarkdown(documents, labels)).toBe('')
  })
})

describe('answerMarkdownWithSources', () => {
  it('appends the resolved list under the label the answer uses', () => {
    const documents = buildCitationModel({ citations: [oib] })
    const out = answerMarkdownWithSources('Die Antwort [1].', documents, labels)

    expect(out).toBe(
      'Die Antwort [1].\n\n## Quellen\n\n' +
        '[1] OIB-Richtlinie 2 – Brandschutz, Ausgabe Mai 2023, S. 18 (Österreichisches Institut für Bautechnik, Wien).'
    )
  })

  it('returns the prose untouched when the turn resolved no sources', () => {
    expect(answerMarkdownWithSources('Nur Prosa.', [], labels)).toBe('Nur Prosa.')
  })
})

describe('answerMarkdown and the answer dialect', () => {
  it('copies the Markdown a directive wraps, never the fences', () => {
    const copied = answerMarkdown(':::procedure\n1. Einreichung :current\n2. Bescheid\n:::\n\n[[card:1]]')
    expect(copied).toContain('1. Einreichung (aktuell)')
    expect(copied).not.toContain(':::')
    expect(copied).not.toContain('[[card:')
  })
})
