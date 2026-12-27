// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { translatorFor } from '@/i18n/namespace'
import { chatCopy } from '@/i18n/namespaces/chat'
import {
  failedCallScene,
  foldScene,
  mockupCitations,
  mockupScene,
  retriedCallScene,
} from '@/test-utils/work-list-scenes'
import { call, retrievalOf } from '@/test-utils/work-list-scene-steps'
import { buildCitationModel, type CitedDocument } from './citations'
import { basisLines, cardForTarget, cardName, locusLabel, openPoints } from './derivation-basis'
import { workRounds } from './work-list'

describe('basisLines', () => {
  const t = translatorFor(chatCopy, 'en')

  test('a line keeps its numbers apart from its text, so the card draws the marker', () => {
    const basis = basisLines(t, buildCitationModel({ citations: mockupCitations() }))
    expect(basis.law[0]).toEqual({
      numbers: [1],
      text: `OIB-Richtlinie 2, Ausgabe Mai 2023, ${t('thinking.node.basis.clause', { clause: '3.1.1' })}`,
    })
    expect(basis.evidence[0]).toEqual({
      numbers: [2],
      text: `Einreichplan EG, ${t('thinking.node.basis.page', { page: 2 })}`,
    })
    for (const line of [...basis.law, ...basis.evidence]) expect(line.text).not.toMatch(/\[\d+\]/)
  })
})

describe('locusLabel', () => {
  const t = translatorFor(chatCopy, 'en')

  test.each([
    ['Pkt. 3.1 p. 5', 'Sec.\u00A03.1 · p.\u00A05', 'Sec.\u00A03.1'],
    ['p. 5', 'p.\u00A05', ''],
    ['figures · p. 5', 'Printed text · p.\u00A05', 'Printed text'],
  ])('reads %s in a PDF with its page and in a text file without one', (detail, inPdf, inText) => {
    expect(locusLabel(t, detail, 'Baubeschreibung.pdf')).toBe(inPdf)
    expect(locusLabel(t, detail, 'Baubesprechung.md')).toBe(inText)
    expect(locusLabel(t, detail)).toBe(inPdf)
  })
})

describe('openPoints name a document as its card does', () => {
  const t = translatorFor(chatCopy, 'en')
  const cards = buildCitationModel({ citations: mockupCitations() })
  const oib = cards.find((doc) => /oib-rl_2_ausgabe/i.test(doc.fileName ?? ''))!
  const foundNotCited = cards.map((doc) =>
    doc === oib ? { ...doc, loci: doc.loci.map((locus) => ({ ...locus, isCited: false })) } : doc
  )

  test('the call said „OIB-RL 2, Ausgabe 2023“; the open point says the card name and edition', () => {
    const open = openPoints(t, workRounds(foldScene(mockupScene())), foundNotCited)
    expect(open).toHaveLength(1)
    expect(open[0]).toContain(cardName(oib))
    expect(cardName(oib)).toBe('OIB-Richtlinie 2, Ausgabe Mai 2023')
    expect(open[0]).not.toMatch(/OIB.RL 2/)
  })

  test('without the citation model the call keeps its own words', () => {
    const open = openPoints(t, workRounds(foldScene(mockupScene())))
    expect(open[0]).toMatch(/OIB.RL 2, Ausgabe 2023/)
  })

  test('a card is found by its file name, by the path the call wrote, or by the Richtlinie it is', () => {
    const plan = cards.find((doc) => doc.fileName === 'Einreichplan EG.pdf')!
    expect(cardForTarget('Einreichplan EG.pdf', cards)).toBe(plan)
    expect(cardForTarget('03 Einreichung/Pläne/Einreichplan EG.pdf', cards)).toBe(plan)
    expect(cardForTarget('OIB-RL 2', cards)).toBe(oib)
    expect(cardForTarget('Statik.pdf', cards)).toBeUndefined()
  })

  test('a Richtlinie of another edition is another document, never renamed to the card', () => {
    expect(cardForTarget('OIB-RL 2, Ausgabe 2019', cards)).toBeUndefined()
    const notesOnly: CitedDocument[] = cards.filter((doc) => doc !== oib)
    expect(cardForTarget('OIB-RL 2, Ausgabe 2023', notesOnly)).toBeUndefined()
  })
})

describe('openPoints say which call failed or broke off, as a noun', () => {
  const t = translatorFor(chatCopy, 'en')

  test('a failed RIS lookup names the lookup and its query', () => {
    const open = openPoints(t, workRounds(foldScene(failedCallScene())))
    expect(open).toEqual(['Cannot be judged: the RIS lookup for “Wiener Garagengesetz 2008” failed.'])
  })

  test('a call left running by a stopped turn is an open point, never a silent success', () => {
    const scene = failedCallScene().map((step) =>
      step.step.kind === 'action' && step.step.status === 'error'
        ? { ...step, step: { ...step.step, status: 'running' as const } }
        : step
    )
    const open = openPoints(t, workRounds(foldScene(scene)))
    expect(open).toEqual([
      'Cannot be judged: the RIS lookup for “Wiener Garagengesetz 2008” was stopped.',
    ])
  })
})

describe('openPoints list only what the answer could not settle', () => {
  const t = translatorFor(chatCopy, 'en')
  const cards = buildCitationModel({ citations: mockupCitations() })
  const oib = cards.find((doc) => /oib-rl_2_ausgabe/i.test(doc.fileName ?? ''))!
  const wbtv: CitedDocument = {
    ...oib,
    id: 'ris:wbtv',
    title: 'Wiener Bautechnikverordnung 2023, § 1',
    fileName: undefined,
    kind: 'building_law',
    origin: 'ris',
  }
  const lawScene = () =>
    foldScene([
      retrievalOf(0, 0),
      ...call('call:l1', 100, 60, {
        round: 0,
        verb: 'law',
        query:
          'Welche Ausgabe der OIB-Richtlinie 2 „Brandschutz“ gilt in Wien und welche Bestimmung erklärt sie für verbindlich?',
        target: '§ 1 Wiener Bautechnikverordnung 2023',
        status: 'ok',
        counts: { hits: 1 },
      }),
      ...call('call:l2', 300, 50, {
        round: 0,
        verb: 'law',
        query: 'Welche Ausgabe der OIB-Richtlinie 2 Brandschutz gilt in Wien?',
        target: 'WBTV 2023, LGBl. 14/2024',
        status: 'empty',
        counts: { hits: 0 },
      }),
    ])

  test('an empty search for something no working search asked stays open, though the answer cites its document', () => {
    const open = openPoints(t, workRounds(foldScene(mockupScene())), cards)
    expect(open).toHaveLength(1)
    expect(open[0]).toContain('Brandabschnitt Tiefgarage')
  })

  test('an empty RIS lookup is settled once a lookup that asked the same found the law the answer cites', () => {
    expect(openPoints(t, workRounds(lawScene()), [wbtv])).toEqual([])
  })

  test('an empty RIS lookup stays open while the answer cites no law from RIS, its act named as written', () => {
    const open = openPoints(t, workRounds(lawScene()), cards)
    expect(open).toHaveLength(1)
    expect(open[0]).toContain('WBTV 2023, LGBl. 14/2024')
    expect(open[0]).not.toContain('›')
  })

  test('an empty RIS lookup for the act a cited source’s binding record names is settled by that record', () => {
    const bound: CitedDocument = {
      ...oib,
      line: {
        ...oib.line,
        role: 'binding',
        route: { work_id: 'work:wbtv', designation: 'WBTV', provision: 'WBTV 2023, LGBl. 14/2024' },
      } as CitedDocument['line'],
    }
    const scene = foldScene([
      retrievalOf(0, 0),
      ...call('call:l2', 300, 50, {
        round: 0,
        verb: 'law',
        query: 'Wie ist OIB-Richtlinie 2 Brandschutz Ausgabe Mai 2023 in Wien verbindlich?',
        target: 'WBTV 2023, LGBl. 14/2024',
        status: 'empty',
        counts: { hits: 0 },
      }),
    ])
    expect(openPoints(t, workRounds(scene), [bound])).toEqual([])
    expect(openPoints(t, workRounds(scene), [oib])).toHaveLength(1)
  })

  test('a failed lookup is settled by a later one that worked and the answer cites, and stays open without it', () => {
    expect(openPoints(t, workRounds(foldScene(retriedCallScene())), [wbtv])).toEqual([])
    expect(openPoints(t, workRounds(foldScene(failedCallScene())), [wbtv])).toHaveLength(1)
  })
})
