// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'
import { animateFrontier, buildGraph } from './flow/build-graph'
import type { SpineFolding } from './flow/round-kind'
import type { ColumnSlot } from './flow/flow-node-data'
import { planFan } from './flow/flow-layout'
import type { ReasoningFlowProps } from './flow/reasoning-flow-props'
import type { CitedDocument } from '../../lib/citations'
import type { RetrievalLedger } from '@/lib/conversations/message-retrieval-ledger'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import type { FileWork } from '../../lib/file-work'
import { storedStep } from '@/test-utils/wire-v2-steps'
import { createTranslator } from '@/i18n/translate'
import type { Translator } from '@/i18n'
import {
  DESKTOP_W,
  PHONE_W,
  base,
  card,
  columnCards,
  columnEdges,
  de,
  en,
  fanSlots,
  spine,
  retrievalStep,
  t,
  toolHit,
} from './flow/reasoning-flow.fixtures'

const madeFile: FileWork = {
  key: 'file:a',
  file: 'Raumbuch.xlsx',
  format: 'excel',
  outcome: 'made',
  phases: [{ kind: 'make', state: 'done', attempts: 1 }],
  steps: 1,
  attempts: 1,
  documents: [],
}

describe('buildGraph — the files and calculations the turn made are a step on the spine', () => {
  test('after the searches, numbered on from them, and before the Basis', () => {
    const steps = [
      retrievalStep(0, 'OIB 2'),
      toolHit('oib', 'a', 0),
      retrievalStep(1, 'Grundriss'),
      toolHit('plan', 'b', 1),
    ]
    const g = buildGraph(
      { ...base, steps, answerConfidence: 'high', works: [madeFile] },
      t,
      planFan(DESKTOP_W, 2),
      [card('a'), card('b')]
    )
    expect(spine(g)).toEqual([
      ['round-0', 'round-1'],
      ['round-1', 'files'],
      ['files', 'findings'],
    ])
    expect(g.rows.at(-2)).toEqual(['files'])
    expect(g.nodes.find((n) => n.id === 'files')!.data).toMatchObject({ step: 3, works: [madeFile] })
  })

  test('a turn that only made a file is that one step, without the question above it', () => {
    const g = buildGraph({ ...base, works: [madeFile] }, t, planFan(DESKTOP_W, 0), [])
    expect(g.rows).toEqual([['files']])
    expect(g.edges).toEqual([])
    expect(g.nodes.find((n) => n.id === 'files')!.data).toMatchObject({ step: 1 })
  })
})

describe('buildGraph — the question the reader just asked is not the first step', () => {
  test('it stands alone while there is nothing else, and an escalation keeps its reason without it', () => {
    const alone = buildGraph(base, t, planFan(DESKTOP_W, 0), [])
    expect(alone.rows).toEqual([['framing']])
    expect(alone.nodes[0]!.data.question).toBeTruthy()

    const escalated = buildGraph({ ...base, escalationReason: 'Zu breit', answerConfidence: 'high' }, t, planFan(DESKTOP_W, 1), [card('a')])
    expect(escalated.rows[0]).toEqual(['framing'])
    expect(escalated.nodes[0]!.data).toMatchObject({ escalation: expect.any(String) })
    expect(escalated.nodes[0]!.data.question).toBeUndefined()
  })
})

describe('buildGraph — parallel wiring (P1-4)', () => {
  test('the documents stand above the Basis, side by side, and the question is not repeated', () => {
    const cards = [card('a'), card('b'), card('c')]
    const g = buildGraph({ ...base, answerConfidence: 'high' }, t, planFan(DESKTOP_W, 3), cards)

    expect(columnCards(g)).toEqual([['a'], ['b'], ['c']])
    expect(spine(g)).toEqual([])
    expect(columnEdges(g)).toHaveLength(0)
  })

  test('each checkpoint hangs the files THAT fetch returned', () => {
    const steps = [
      retrievalStep(0, 'OIB 2'),
      toolHit('oib', 'a', 0),
      retrievalStep(1, 'Grundriss', 'Die Richtlinie staffelt nach GK — der Plan fehlt.'),
      toolHit('plan', 'b', 1),
    ]
    const g = buildGraph(
      { ...base, steps, answerConfidence: 'high' },
      t,
      planFan(DESKTOP_W, 2),
      [card('a'), card('b')]
    )
    expect(columnCards(g)).toEqual([['a'], ['b']])
    expect(g.nodes.map((n) => n.id)).toEqual([
      'round-0',
      'r0-col-0',
      'round-1',
      'r1-col-0',
      'findings',
    ])
    expect(spine(g)).toEqual([
      ['round-0', 'round-1'],
      ['round-1', 'findings'],
    ])
    const round0 = g.nodes.find((n) => n.id === 'round-0')!.data as { actions: string[] }
    const round1 = g.nodes.find((n) => n.id === 'round-1')!.data as { text: string; actions: string[] }
    expect(round0.actions).toEqual(['thinking.stepName.corpus'])
    expect(round1.text).toContain('der Plan fehlt')
    expect(g.rows).toEqual([
      ['round-0'],
      ['r0-col-0'],
      ['round-1'],
      ['r1-col-0'],
      ['findings'],
    ])
  })

  test('a merged knowledge_search step still hangs each fetch\'s files on its checkpoint', () => {
    const merged = storedStep({
      id: 'sources:merged',
      kind: 'sources',
      tool: 'knowledge_search',
      lanes: [
        { key: 'building_law_oib', label: 'OIB-Richtlinie', kind: 'building_law', hit_count: 1, sources: [{ name: 'a.pdf', round: 0 }] },
        { key: 'project', label: 'Projektwissen', kind: 'project', hit_count: 1, sources: [{ name: 'b.pdf', round: 1 }] },
      ],
    })
    const g = buildGraph(
      {
        ...base,
        steps: [retrievalStep(0, 'OIB 2'), retrievalStep(1, 'Grundriss'), merged],
        answerConfidence: 'high',
      },
      t,
      planFan(DESKTOP_W, 2),
      [card('a'), card('b')]
    )
    expect(columnCards(g)).toEqual([['a'], ['b']])
  })

  test('the spine speaks the checkpoint, never the search query (PF-12)', () => {
    const steps = [
      retrievalStep(0, 'OIB 3 Pkt. 3.4.2'),
      retrievalStep(
        1,
        'Überhang Dachrand',
        'OIB 3 Pkt. 3.4.2 verweist auf den lichten Einfallswinkel — messe den Überhang.'
      ),
    ]
    const g = buildGraph(
      { ...base, steps, answerConfidence: 'high' },
      t,
      planFan(DESKTOP_W, 2),
      [card('a'), card('b')]
    )
    const round0 = g.nodes.find((n) => n.id === 'round-0')!.data as {
      label: string
      sub: string
      text: string
    }
    const round1 = g.nodes.find((n) => n.id === 'round-1')!.data as {
      label: string
      sub: string
      text: string
    }
    expect(round0.text).toBe('')
    expect(round0.label).toBe('thinking.node.stepTab')
    expect(round1.label).toBe('thinking.node.stepTab')
    expect(round0.sub).toBe('thinking.node.stepKindSearch')
    expect(round1.sub).toBe('thinking.node.stepKindConclusion')
    expect(round1.text).toBe(
      'OIB 3 Pkt. 3.4.2 verweist auf den lichten Einfallswinkel — messe den Überhang.'
    )
    expect(round0.text).not.toContain('OIB 3 Pkt. 3.4.2')
    expect(round1.text).not.toContain('Überhang Dachrand')
  })

  test('the typed sublabel reads reason × files off the round', () => {
    const steps = [
      retrievalStep(0, 'q0', 'Die Grundregel steht.'),
      toolHit('a', 'a', 0),
      retrievalStep(1, 'q1'),
      toolHit('b', 'b', 1),
    ]
    const g = buildGraph(
      { ...base, steps, answerConfidence: 'high' },
      t,
      planFan(DESKTOP_W, 2),
      [card('a'), card('b')]
    )
    const sub = (i: number) =>
      (g.nodes.find((n) => n.id === `round-${i}`)!.data as { sub: string }).sub
    expect(sub(0)).toBe('thinking.node.stepKindFinding')
    expect(sub(1)).toBe('thinking.node.stepKindRead')
  })

  test.each(['de', 'en'])('%s numbers every layer Schritt N / Step N, with the kind beside it', (locale) => {
    const dictionary = locale === 'de' ? de : en
    const translator = createTranslator(dictionary, 'chat') as Translator
    const steps = [
      retrievalStep(0, 'q0', 'Zuerst die Grundregel.'),
      toolHit('a', 'a', 0),
      retrievalStep(1, 'q1'),
    ]
    const g = buildGraph(
      { ...base, steps, answerConfidence: 'high' },
      translator,
      planFan(DESKTOP_W, 1),
      [card('a')]
    )
    const layer = (i: number) =>
      g.nodes.find((n) => n.id === `round-${i}`)!.data as { label: string; sub: string }
    expect(layer(0).label).toContain('1')
    expect(layer(1).label).toContain('2')
    for (const i of [0, 1]) {
      expect(layer(i).label).not.toContain('thinking.')
      expect(layer(i).sub).not.toContain('thinking.')
      expect(layer(i).sub.trim().length).toBeGreaterThan(0)
    }
    expect(layer(0).label).not.toEqual(layer(1).label)
  })

  test('stacked columns take no edge — nothing pierces a card', () => {
    const cards = Array.from({ length: 8 }, (_, i) => card(`s${i}`))
    const fan = planFan(DESKTOP_W, 8)
    const g = buildGraph({ ...base, answerConfidence: 'high' }, t, fan, cards)

    const columnIds = g.nodes.filter((n) => n.type === 'sourceColumn').map((n) => n.id)
    expect(columnIds.length).toBe(fan.columns.length)
    expect(columnEdges(g)).toHaveLength(0)
    expect(columnCards(g).flat().sort()).toEqual(cards.map((c) => c.id).sort())
  })

  test('phone: the single grouped column stands beside the spine', () => {
    const g = buildGraph({ ...base, answerConfidence: 'high' }, t, planFan(PHONE_W, 2), [card('a'), card('b')])

    expect(g.nodes.map((n) => n.id)).toEqual(['col-0', 'findings'])
    expect((g.nodes.find((n) => n.id === 'col-0')!.data as unknown as { grouped: boolean }).grouped).toBe(true)
    expect(spine(g)).toEqual([])
    expect(g.rows).toEqual([['col-0'], ['findings']])
  })
})

describe('the live frontier: only the spine into the newest row marches', () => {
  const liveSpine = (): ReasoningFlowProps => ({
    ...base,
    live: true,
    steps: [
      retrievalStep(0, 'q0', 'Grundregel steht.'),
      toolHit('h0', 'a', 0),
      retrievalStep(1, 'q1', 'Treppenraum offen.'),
      toolHit('h1', 'b', 1),
    ],
  })

  test('while live, exactly the edges into the newest row are animated', () => {
    const cards = [card('a'), card('b')]
    const g = buildGraph(liveSpine(), t, planFan(DESKTOP_W, 2), cards)
    const newest = g.rows.at(-1)!
    const edges = animateFrontier(g.edges, newest)
    const into = edges.filter((e) => newest.includes(e.target))
    expect(into.length).toBeGreaterThan(0)
    for (const e of into) expect(e.animated).toBe(true)
    for (const e of edges.filter((e) => !newest.includes(e.target))) expect(e.animated).toBeUndefined()
  })

  test('a settled graph has no animated edge', () => {
    const cards = [card('a'), card('b')]
    const g = buildGraph({ ...liveSpine(), live: false, answerConfidence: 'high' }, t, planFan(DESKTOP_W, 2), cards)
    expect(g.edges.length).toBeGreaterThan(0)
    expect(animateFrontier(g.edges, []).some((e) => e.animated)).toBe(false)
    expect(g.edges.some((e) => e.animated)).toBe(false)
  })
})

describe('a ledger round draws its own fan', () => {
  const steps: StoredThinkingStep[] = [
    retrievalStep(0, 'Fluchtweglänge GK4'),
    toolHit('a0', 'a', 0),
    toolHit('b0', 'b', 0),
    retrievalStep(1, 'Treppenraum', 'Die Grundregel steht.', ['read_passage']),
    toolHit('a1', 'a', 1),
    toolHit('b1', 'b', 1),
    retrievalStep(2, 'Treppenraum', 'Ich lese die Punkte selbst.', ['read_passage']),
    toolHit('a2', 'a', 2),
  ]

  const entry = (
    index: number,
    docs: RetrievalLedger[number]['docs'],
    newDocs: string[],
    tools: string[]
  ): RetrievalLedger[number] => ({
    index,
    key: 'status.retrieval.withQuery',
    tools,
    corpora: ['knowledge'],
    docs,
    newDocs,
    hits: docs.length,
    documents: new Set(docs.map((d) => d.name.toLowerCase())).size,
  })

  const ledger: RetrievalLedger = [
    entry(0, [{ name: 'a.pdf' }, { name: 'b.pdf' }], ['a.pdf', 'b.pdf'], ['knowledge_search']),
    entry(
      1,
      [
        { name: 'a.pdf', detail: 'S. 12' },
        { name: 'b.pdf', detail: 'S. 3' },
      ],
      ['a.pdf', 'b.pdf'],
      ['read_passage']
    ),
    entry(
      2,
      [
        { name: 'a.pdf', detail: 'Pkt. 3.1' },
        { name: 'a.pdf', detail: 'Pkt. 3.2' },
      ],
      [],
      ['read_passage']
    ),
  ]

  const build = (retrievalLedger?: RetrievalLedger) =>
    buildGraph(
      { ...base, steps, answerConfidence: 'high', ...(retrievalLedger ? { retrievalLedger } : {}) },
      t,
      planFan(DESKTOP_W, 2),
      [card('a'), card('b')]
    )

  test('each slot is the same turn-level card, at the loci THAT round read', () => {
    const g = build(ledger)
    expect(fanSlots(g, 1).map((s) => s.card?.id)).toEqual(['a', 'b'])
    expect(fanSlots(g, 1).map((s) => s.loci?.map((l) => l.detail))).toEqual([['S. 12'], ['S. 3']])
    expect(fanSlots(g, 0).map((s) => s.loci?.map((l) => l.detail))).toEqual([[undefined], [undefined]])
  })

  test('one document opened at two clauses is ONE slot carrying both', () => {
    const g = build(ledger)
    const slots = fanSlots(g, 2)
    expect(slots.map((s) => s.card?.id)).toEqual(['a'])
    expect(slots[0]!.loci?.map((l) => l.detail)).toEqual(['Pkt. 3.1', 'Pkt. 3.2'])
  })

  test('a file an earlier round OPENED is marked; one a search only ranked is not', () => {
    const g = build(ledger)
    expect(fanSlots(g, 0).map((s) => s.loci?.map((l) => l.repeat))).toEqual([[false], [false]])
    expect(fanSlots(g, 1).map((s) => s.loci?.map((l) => l.repeat))).toEqual([[false], [false]])
    expect(fanSlots(g, 2).map((s) => s.loci?.map((l) => l.repeat))).toEqual([[true, true]])
  })

  test('a ledger doc the card model has no card for keeps its slot, bare', () => {
    const g = build([
      ledger[0]!,
      entry(1, [{ name: 'a.pdf', detail: 'S. 12' }, { name: 'Reparatur.pdf', detail: 'S. 1' }], [], [
        'read_passage',
      ]),
    ])
    const slots = fanSlots(g, 1)
    expect(slots.map((s) => s.card?.id)).toEqual(['a', undefined])
    expect(slots[1]!.name).toBe('Reparatur.pdf')
    expect(slots[1]!.loci).toEqual([{ detail: 'S. 1', repeat: true }])
  })

  test('no ledger: the fan is the filename match, exactly as before', () => {
    const g = build()
    expect(columnCards(g)).toEqual([['a'], ['b'], ['a'], ['b'], ['a']])
    for (const i of [0, 1]) expect(fanSlots(g, i).map((s) => s.loci)).toEqual([undefined, undefined])
  })

  test('a round the ledger does not have falls back on its own', () => {
    const g = build([ledger[0]!])
    expect(fanSlots(g, 0).map((s) => s.loci?.map((l) => l.repeat))).toEqual([[false], [false]])
    expect(fanSlots(g, 1).map((s) => s.loci)).toEqual([undefined, undefined])
    expect(columnCards(g)).toEqual([['a'], ['b'], ['a'], ['b'], ['a']])
  })

  test('a round that only opened passages is an Öffnen layer, not a search', () => {
    const g = build(ledger)
    const sub = (i: number) => (g.nodes.find((n) => n.id === `round-${i}`)!.data as { sub: string }).sub
    expect(sub(0)).toBe('thinking.node.stepKindRead')
    expect(sub(1)).toBe('thinking.node.stepKindOpen')
  })

  test('a ledger round that returned nothing is a miss, not a search', () => {
    const empty: RetrievalLedger = [entry(0, [], [], ['knowledge_search']), ledger[1]!, ledger[2]!]
    const g = build(empty)
    const sub = (i: number) => (g.nodes.find((n) => n.id === `round-${i}`)!.data as { sub: string }).sub
    expect(sub(0)).toBe('thinking.node.stepKindNoHits')
    const concluded: RetrievalLedger = [entry(0, [], [], ['knowledge_search']), ledger[1]!, ledger[2]!]
    const withThought = buildGraph(
      {
        ...base,
        steps: [retrievalStep(0, 'Fluchtweg', 'Die Regel steht nicht im Bestand.'), ...steps.slice(1)],
        answerConfidence: 'high',
        retrievalLedger: concluded,
      },
      t,
      planFan(DESKTOP_W, 2),
      [card('a'), card('b')]
    )
    expect((withThought.nodes.find((n) => n.id === 'round-0')!.data as { sub: string }).sub).toBe(
      'thinking.node.stepKindNoHits'
    )
    const legacy = build(undefined)
    expect(
      (legacy.nodes.find((n) => n.id === 'round-0')!.data as { sub: string }).sub
    ).not.toBe('thinking.node.stepKindNoHits')
  })

  test('an uncited corpus document is named by its title, never by its storage key', () => {
    const titled = 'oib-rl-2-2019-text-4a5eab72c567'
    const untitled = 'oib-rl-2-1-2019-text-66f337515389'
    const graph = (folding?: SpineFolding) =>
      buildGraph(
        {
          ...base,
          steps,
          answerConfidence: 'high',
          retrievalLedger: [
            entry(0, [{ name: titled, title: 'OIB-Richtlinie 2' }, { name: untitled }], [titled, untitled], [
              'knowledge_search',
            ]),
          ],
        },
        createTranslator(de, 'chat') as Translator,
        planFan(DESKTOP_W, 2),
        [card('a'), card('b')],
        folding
      )
    const folds = graph()
      .nodes.filter((n) => n.id.startsWith('r0-col-'))
      .flatMap((n) => (n.data as { cards: ColumnSlot[] }).cards)
      .flatMap((slot) => (slot.type === 'fold' ? [slot] : []))
    expect(folds.map((fold) => [fold.count, fold.names])).toEqual([[2, ['OIB-Richtlinie 2', 'Quelle ohne Titel']]])

    const round0 = graph({ folded: new Set([0]), onToggle: () => {} }).nodes.find((n) => n.id === 'round-0')!
    const summary = (round0.data as { foldSummary: string }).foldSummary
    expect(summary).toContain('OIB-Richtlinie 2')
    expect(summary).not.toMatch(/text-[0-9a-f]/i)
  })

  test('a folded ledger round folds to the locus IT read, never the turn aggregate', () => {
    const cited: CitedDocument = {
      ...card('a'),
      loci: [{ key: 'p:4', page: 4, isCited: true, number: 1 }],
    }
    const folding: SpineFolding = { folded: new Set([1]), onToggle: () => {} }
    const g = buildGraph(
      {
        ...base,
        steps,
        answerConfidence: 'high',
        retrievalLedger: [
          ledger[0]!,
          entry(1, [{ name: 'a.pdf', detail: 'S. 12' }], [], ['read_passage']),
        ],
      },
      createTranslator(de, 'chat') as Translator,
      planFan(DESKTOP_W, 2),
      [cited],
      folding
    )
    const round1 = g.nodes.find((n) => n.id === 'round-1')!.data as { foldSummary: string }
    expect(round1.foldSummary).toContain('S. 12')
    expect(round1.foldSummary).not.toContain('S. 4')
  })
})
