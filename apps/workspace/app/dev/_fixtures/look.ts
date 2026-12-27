import type { AnswerCard } from '@/shared/cards/schemas'

export const LOOK_SHEET_ID = 'dev-look-sheet'
export const LOOK_HIDDEN_ID = 'dev-look-hidden'
export const LOOK_SHEET_NAME = 'WBN_Grundriss_1OG_Index_C.pdf'

type LookCardData = Extract<AnswerCard, { type: 'look' }>

const PLANKOPF = [0.765, 0.852, 0.225, 0.135]
const TOP_1 = [0.084, 0.62, 0.13, 0.225]
const CORE = [0.415, 0.39, 0.105, 0.16]
const ANSWER_A = [0.12, 0.66, 0.05, 0.04]

export const LOOK_CARD: LookCardData = {
  type: 'look',
  counts: null,
  document: { id: LOOK_SHEET_ID, name: LOOK_SHEET_NAME, shelf: 'stored' },
  items: [
    {
      origin: 'look',
      page: 1,
      frame: 'page',
      scope: 'region',
      region: PLANKOPF,
      where: 'unten rechts',
      question: 'Planstand und Index im Plankopf?',
      reading: 'Index C, Maßstab 1:100',
      label: null,
      letter: null,
      point: null,
      image_index: null,
      revision_id: null,
    },
    {
      origin: 'look',
      page: 1,
      frame: 'page',
      scope: 'region',
      region: TOP_1,
      where: 'links unten',
      question: 'Fläche Wohnen/Essen Top 1?',
      reading: '38,42 m²',
      label: null,
      letter: null,
      point: null,
      image_index: null,
      revision_id: null,
    },
    {
      origin: 'reference',
      page: 1,
      frame: 'page',
      scope: 'region',
      region: CORE,
      where: 'in der Mitte',
      label: 'Treppenhaus-Kern',
      letter: null,
      question: null,
      reading: null,
      point: null,
      image_index: null,
      revision_id: null,
    },
    {
      origin: 'answer',
      letter: 'A',
      page: 1,
      frame: 'page',
      scope: 'region',
      region: ANSWER_A,
      where: 'links unten',
      label: null,
      question: null,
      reading: null,
      point: null,
      image_index: null,
      revision_id: null,
    },
  ],
}

export const LOOK_CARD_NO_ACCESS: LookCardData = {
  type: 'look',
  counts: null,
  document: { id: LOOK_HIDDEN_ID, name: 'Brandschutzplan_EG.pdf', shelf: 'stored' },
  items: [
    {
      origin: 'look',
      page: 3,
      frame: 'page',
      scope: 'overview',
      region: null,
      where: null,
      question: 'Fluchtwege im Erdgeschoss?',
      reading: null,
      label: null,
      letter: null,
      point: null,
      image_index: null,
      revision_id: null,
    },
  ],
}

const look = (n: number, region: number[] | null, where: string | null, question: string, reading: string) => ({
  type: 'STEP_FINISHED',
  step: {
    id: `look:${n}`,
    kind: 'look',
    round: 0,
    document_name: LOOK_SHEET_NAME,
    document_id: LOOK_SHEET_ID,
    shelf: 'stored',
    page: 1,
    region,
    where,
    question,
    reading,
  },
})

export const LOOK_STEP_BODIES: Record<string, unknown>[] = [
  {
    type: 'STEP_FINISHED',
    step: {
      id: 'status:retrieval:0',
      kind: 'retrieval',
      round: 0,
      key: 'status.retrieval.withQuery',
      values: { corpus: 'knowledge', query: 'Grundriss 1. OG Plankopf' },
      tools: ['knowledge_search'],
      reason: 'Der Grundriss 1. OG ist das Blatt, auf dem Index und Flächen stehen.',
    },
  },
  {
    type: 'STEP_FINISHED',
    step: {
      id: 'sources:0:knowledge_search:1',
      kind: 'sources',
      round: 0,
      tool: 'knowledge_search',
      lanes: [
        {
          key: 'project',
          label: 'Projektdokumente',
          kind: 'project',
          hit_count: 1,
          sources: [{ name: LOOK_SHEET_NAME }],
        },
      ],
    },
  },
  look(1, null, null, 'Welches Blatt ist das?', 'Grundriss 1. Obergeschoss'),
  look(2, PLANKOPF, 'unten rechts', 'Planstand und Index im Plankopf?', 'Index C, Maßstab 1:100'),
  look(3, TOP_1, 'links unten', 'Fläche Wohnen/Essen Top 1?', '38,42 m²'),
]

const measure = (n: number, verb: 'measure' | 'read', status: 'ok' | 'empty', shape: Record<string, unknown> | null) => ({
  type: 'STEP_FINISHED',
  step: {
    id: `action:m${n}`,
    kind: 'action',
    call_id: `m${n}`,
    round: 0,
    verb,
    status,
    query: 'drawing clearance p.1',
    target: LOOK_SHEET_NAME,
    document_id: LOOK_SHEET_ID,
    pages: '1',
    ...(shape ? { measure: shape } : {}),
  },
})

export const MEASURE_STEP_BODIES: Record<string, unknown>[] = [
  measure(1, 'read', 'ok', null),
  measure(2, 'measure', 'ok', {
    quantity: 'clearance',
    points: [
      [0.3085, 0.573],
      [0.3085, 0.5433],
    ],
    value: 1.764,
    unit: 'm',
    basis: 'estimated',
    ratio: 100,
  }),
  measure(3, 'measure', 'ok', {
    quantity: 'distance',
    points: [
      [0.2122, 0.7548],
      [0.3406, 0.7548],
    ],
    value: 10.795,
    unit: 'm',
    basis: 'confirmed',
    ratio: 100,
  }),
  measure(4, 'measure', 'ok', {
    quantity: 'area',
    points: [
      [0.5331, 0.5433],
      [0.6615, 0.5433],
      [0.6615, 0.3055],
      [0.5331, 0.3055],
    ],
    value: 152.52,
    unit: 'm2',
    basis: 'printed',
  }),
  measure(5, 'measure', 'empty', null),
]
