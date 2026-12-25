import type { TimedStep } from './work-list-scene-steps'
import { call, retrievalOf, sourcesOf } from './work-list-scene-steps'
import { CONCEPT, DESCRIPTION } from './work-list-scene-documents'

const said = (at: number, round: number, reason: string): TimedStep => ({
  at,
  type: 'STEP_FINISHED',
  step: {
    id: `status:action:${round}`,
    kind: 'status',
    slot: `action:${round}`,
    key: 'status.action.remember',
    detail: { reason, round },
  },
})

export const failedCallScene = (): TimedStep[] =>
  [
    retrievalOf(0, 1, 'Die Garagenvorschrift im RIS und die Stellplätze im Projekt nachsehen.'),
    ...call('call:f1', 100, 3000, {
      round: 1,
      verb: 'law',
      query: 'Wiener Garagengesetz 2008',
      status: 'error',
    }),
    ...call('call:f2', 120, 900, {
      round: 1,
      verb: 'search',
      mode: 'meaning',
      shelf: 'project',
      query: 'Stellplätze Tiefgarage',
      status: 'ok',
      counts: { hits: 4, documents: 2 },
    }),
    sourcesOf(1100, 'call:f2', 1, [
      { name: CONCEPT, detail: 'S. 9', kind: 'project' },
      { name: DESCRIPTION, detail: 'S. 4', kind: 'project' },
    ]),
  ].sort((a, b) => a.at - b.at)

export const nothingWorkedScene = (): TimedStep[] =>
  [
    retrievalOf(0, 1, 'Die Stützen im Erdgeschoss im Modell abfragen.'),
    ...call('call:n1', 100, 600, { round: 1, verb: 'workspace', target: 'bim-model-query', operation: 'bim-model-query', status: 'error' }),
    ...call('call:n2', 120, 600, { round: 1, verb: 'workspace', target: 'bim-model-query', operation: 'bim-model-query', status: 'error' }),
  ].sort((a, b) => a.at - b.at)

export const retriedCallScene = (): TimedStep[] =>
  [
    ...failedCallScene(),
    ...call('call:f3', 3200, 800, {
      round: 1,
      verb: 'law',
      query: 'Wiener Garagengesetz 2008',
      status: 'ok',
      counts: { hits: 2 },
    }),
  ].sort((a, b) => a.at - b.at)

const LAW = 'Bauordnung für Wien'

const refusedInput = { status: 'error', failure: 'misfit', operation: 'law-lookup' }

const refusedLookups = (): TimedStep[] => [
  retrievalOf(0, 1, 'In der Bauordnung für Wien nachsehen, wie viele Stellplätze die Garage braucht.'),
  ...call('call:r1', 100, 90, { round: 1, verb: 'law', query: LAW, target: LAW, ...refusedInput }),
  ...call('call:r2', 110, 95, { round: 1, verb: 'law', query: 'Garagengesetz', ...refusedInput }),
]

const answeredLookup = (): TimedStep[] => [
  retrievalOf(3000, 2),
  ...call('call:r3', 3100, 1400, {
    round: 2,
    verb: 'law',
    query: 'Stellplatzverpflichtung bei Neubauten',
    target: LAW,
    operation: 'law-lookup',
    status: 'ok',
    counts: { hits: 2 },
  }),
  ...call('call:r4', 3110, 700, {
    round: 2,
    verb: 'search',
    mode: 'meaning',
    shelf: 'project',
    query: 'Stellplätze Tiefgarage',
    operation: 'knowledge-search',
    status: 'ok',
    counts: { hits: 4, documents: 2 },
  }),
]

const inOrder = (steps: TimedStep[]): TimedStep[] => steps.sort((a, b) => a.at - b.at)

export const correctedCallScene = (): TimedStep[] => inOrder([...refusedLookups(), ...answeredLookup()])

export const correctingLiveScene = (): TimedStep[] => inOrder(refusedLookups())

export const givenUpCallScene = (): TimedStep[] =>
  inOrder([
    ...refusedLookups(),
    ...answeredLookup().filter(({ step }) => step.operation !== 'law-lookup'),
    ...call('call:r5', 4200, 80, {
      round: 2,
      verb: 'workspace',
      target: 'conversation-delete',
      status: 'error',
      failure: 'misfit',
      operation: 'conversation-change',
    }),
  ])

export const repeatedScriptScene = (): TimedStep[] => {
  const read = (id: string, at: number, round: number, outcome: Record<string, unknown>) =>
    call(id, at, 60, {
      round,
      verb: 'workspace',
      target: 'document-get',
      operation: 'document-get',
      ...outcome,
    })
  const refused = { status: 'error', failure: 'misfit' }
  return inOrder([
    said(0, 1, 'Die Dokumente der Einreichung in einem Schritt lesen.'),
    ...read('call:s1', 100, 1, refused),
    ...read('call:s2', 110, 1, refused),
    ...read('call:s3', 120, 1, refused),
    said(3000, 2, 'Die Dokumente der Einreichung in einem Schritt lesen.'),
    ...read('call:s4', 3100, 2, { status: 'ok' }),
    ...read('call:s5', 3110, 2, { status: 'ok' }),
  ])
}

export const singleReadScene = (): TimedStep[] => [
  retrievalOf(0, 1),
  ...call('call:s1', 100, 700, {
    round: 1,
    verb: 'read',
    target: CONCEPT,
    pages: '7',
    status: 'ok',
    counts: { hits: 1 },
  }),
  sourcesOf(800, 'call:s1', 1, [{ name: CONCEPT, detail: 'S. 7', kind: 'project' }]),
]

export const manyCallsScene = (): TimedStep[] => {
  const reads = Array.from({ length: 7 }, (_, i) =>
    call(`call:r${i}`, 200 + i * 10, 600, {
      round: 1,
      verb: 'read',
      target: `Plan ${i + 1}.pdf`,
      pages: String(i + 1),
      status: 'ok',
      counts: { hits: i % 3 === 0 ? 3 : 2 },
    })
  ).flat()
  return [
    retrievalOf(0, 1),
    ...reads,
    ...call('call:m1', 100, 1200, {
      round: 1,
      verb: 'search',
      mode: 'meaning',
      shelf: 'base',
      target: 'OIB-RL 4, Ausgabe 2023',
      query: 'Fluchtweglänge Garage',
      status: 'empty',
      counts: { hits: 0 },
    }),
    ...call('call:m2', 110, 900, {
      round: 1,
      verb: 'search',
      mode: 'exact',
      shelf: 'project',
      query: 'EI 90',
      status: 'ok',
      counts: { hits: 5, documents: 2 },
    }),
    ...call('call:m3', 120, 400, {
      round: 1,
      verb: 'list',
      target: '04 Ausführung/Brandschutz',
      status: 'ok',
      counts: { files: 9, folders: 1 },
    }),
    ...call('call:m4', 130, 2200, {
      round: 1,
      verb: 'web',
      query: 'ÖNORM B 3806 Brandabschnitt',
      status: 'ok',
      counts: { hits: 6 },
    }),
    ...call('call:m5', 140, 1500, {
      round: 1,
      verb: 'lookup',
      query: 'Tiefgarage Brandabschnitt Referenzprojekt',
      status: 'ok',
      counts: { hits: 2, documents: 1 },
    }),
    ...call('call:m6', 150, 1700, {
      round: 1,
      verb: 'model',
      query: 'Fläche je Brandabschnitt',
      status: 'ok',
    }),
  ].sort((a, b) => a.at - b.at)
}

export const workspaceCallsScene = (): TimedStep[] => [
  said(0, 1, 'Die Projekte und die offenen Aufgaben ansehen.'),
  ...call('call:w1', 100, 300, {
    round: 1,
    verb: 'workspace',
    target: 'project-list',
    status: 'ok',
    counts: { items: 14 },
  }),
  ...call('call:w2', 120, 400, {
    round: 1,
    verb: 'workspace',
    target: 'project-list',
    status: 'error',
    failure: 'unavailable',
  }),
  said(900, 2, 'Den alten Chat zum Löschen vorschlagen.'),
  ...call('call:w3', 1000, 500, {
    round: 2,
    verb: 'workspace',
    target: 'conversation-delete',
    status: 'ok',
    proposed: true,
  }),
  ...call('call:w4', 1600, 900, {
    round: 2,
    verb: 'workspace',
    target: 'conversation-delete',
    status: 'error',
    failure: 'unclear',
  }),
]
