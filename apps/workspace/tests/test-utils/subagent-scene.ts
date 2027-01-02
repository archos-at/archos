import type { CitationSource } from '@/features/chat/types'
import { mockupCitations } from './work-list-scenes'
import { CONCEPT, OIB_2, PLAN, PLAN_ID } from './work-list-scene-documents'
import { call, retrievalOf, sourcesOf, type Hit, type TimedStep, type WireStepInput } from './work-list-scene-steps'

export const SUBAGENT_QUESTION =
  'Prüfe die Einreichung der Wohnanlage auf Fluchtwege, Absturzsicherungen und Brandabschnitte.'

const OIB_4 = 'OIB-RL_4_Nutzungssicherheit_Ausgabe_Mai_2023.pdf'

interface Lookup {
  at: number
  ms: number
  step: WireStepInput
  hits?: Hit[]
}

interface Part {
  run: string
  title: string
  from: number
  to: number
  finding?: string
  brief: string
  report?: string
  lookups: Lookup[]
}

const search = (query: string, hits: number, shelf = 'base'): WireStepInput => ({
  verb: 'search',
  mode: 'meaning',
  shelf,
  query,
  status: hits > 0 ? 'ok' : 'empty',
  counts: { hits },
})

const read = (target: string, pages: string, extra: WireStepInput = {}): WireStepInput => ({
  verb: 'read',
  target,
  pages,
  status: 'ok',
  ...extra,
})

const ROUTES: Part = {
  run: 'routes',
  title: 'Fluchtwege',
  from: 1400,
  to: 9800,
  brief: 'Längste Gehweglänge je Geschoß am Einreichplan messen und mit Pkt. 5.1.1 der OIB-Richtlinie 2 vergleichen. Geländer und Brandabschnitte prüfen andere.',
  report:
    '- Top 14, 2. Obergeschoß: 43 m bis zum Stiegenhaus, gemessen im Einreichplan, Seite 2.\n- OIB-Richtlinie 2, Pkt. 5.1.1: „höchstens 40 m Gehweglänge“.\n- Nicht gefunden: ein zweiter Fluchtweg für Top 14.',
  finding: 'Der Fluchtweg aus Top 14 misst 43 m und überschreitet die zulässigen 40 m.',
  lookups: [
    { at: 1700, ms: 1300, step: search('Fluchtweglänge Gehweglänge 40 m', 4), hits: [{ name: OIB_2, detail: 'Pkt. 5.1.1', kind: 'building_law' }] },
    { at: 3300, ms: 2200, step: read(PLAN, '2-3', { document_id: PLAN_ID }), hits: [{ name: PLAN, detail: 'S. 2', kind: 'project' }] },
    { at: 6000, ms: 2600, step: { verb: 'look', target: PLAN, document_id: PLAN_ID, pages: '2', status: 'ok' } },
  ],
}

const RAILS: Part = {
  run: 'rails',
  title: 'Absturzsicherungen',
  from: 1410,
  to: 6900,
  brief: 'Höhe der Geländer an Balkonen und Loggien feststellen und mit der OIB-Richtlinie 4 vergleichen.',
  report: '- Balkone und Loggien: 1,10 m, Brandschutzkonzept, Seite 7.',
  finding: 'Alle Geländer sind 1,10 m hoch und halten die Mindesthöhe ein.',
  lookups: [
    { at: 1900, ms: 1700, step: read(OIB_4, '9'), hits: [{ name: OIB_4, detail: 'Pkt. 4.2.1', kind: 'building_law' }] },
    { at: 4000, ms: 1900, step: search('Geländerhöhe Balkon Loggia', 6, 'project'), hits: [{ name: CONCEPT, detail: 'S. 7', kind: 'project' }] },
  ],
}

const SECTIONS: Part = {
  run: 'sections',
  title: 'Brandabschnitte',
  from: 1420,
  to: 12400,
  brief: 'Flächen der Brandabschnitte feststellen, auch in der Tiefgarage.',
  finding: 'Für die Tiefgarage fehlt der Nachweis der Brandabschnittsfläche.',
  lookups: [
    { at: 2100, ms: 1800, step: search('Brandabschnitt Tiefgarage', 0) },
    { at: 4200, ms: 2400, step: read(CONCEPT, '7'), hits: [{ name: CONCEPT, detail: 'S. 7', kind: 'project' }] },
    { at: 7200, ms: 3900, step: search('Brandabschnitt Fläche höchstens', 3), hits: [{ name: OIB_2, detail: 'Pkt. 3.1.1', kind: 'building_law' }] },
  ],
}

const subagentRow = ({ run, title, brief }: Part, fields: WireStepInput): WireStepInput => ({
  id: `subagent:${run}`,
  kind: 'subagent',
  title,
  brief,
  ...fields,
})

const ofPart = (part: Part): TimedStep[] => [
  { at: part.from, type: 'STEP_STARTED', step: subagentRow(part, { status: 'running' }) },
  ...part.lookups.flatMap(({ at, ms, step, hits }, round) => {
    const id = `call:${part.run}${round}`
    const steps = call(id, at, ms, { round, ...step })
    const all = hits ? [...steps, sourcesOf(at + ms, id, round, hits)] : steps
    return all.map((timed) => ({ ...timed, step: { ...timed.step, subagent_run_id: part.run } }))
  }),
  {
    at: part.to,
    type: 'STEP_FINISHED',
    step: subagentRow(part, part.finding ? { status: 'ok', finding: part.finding, report: part.report } : { status: 'error' }),
  },
]

const sections = (fails: boolean): Part => (fails ? { ...SECTIONS, to: 8000, finding: undefined, report: undefined } : SECTIONS)

export const SUBAGENT_SCENE_MS = 15_500

export const subagentScene = ({ until = Infinity, fails = false }: { until?: number; fails?: boolean } = {}): TimedStep[] =>
  [
    retrievalOf(300, 1, 'Zuerst klären, welche Pläne zur Einreichung gehören.'),
    ...call('call:own', 400, 700, {
      round: 1,
      verb: 'list',
      target: '03 Einreichung/Unterlagen',
      status: 'ok',
      counts: { files: 12, folders: 2 },
    }),
    ...[ROUTES, RAILS, sections(fails)].flatMap(ofPart),
  ]
    .filter(({ at }) => at <= until)
    .sort((a, b) => a.at - b.at)

export const subagentCitations = (): CitationSource[] => mockupCitations()
