// @disk-inputs: ../../tests/fixtures/citation_pipeline/wire_sources.json
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  encodeBackendReadSources,
  encodeBackendSources,
} from '@/lib/conversations/agent-answer-metadata'
import { CITATION_LINE_KEYS } from '@/shared/citation-line'
import type { CitationSource, WireCitationSource } from '../../types'
import { citationFromWire } from '../wire-citation'
import { decodeCitations, encodeCitations, STORED_CITATION_FIELDS } from './persistence'

const WHEN = new Date('2026-12-01T10:00:00.000Z')
const DOCUMENT = '0b6d3c1e-7a52-4c1b-9b36-5f1d2a3c4e5f'
const VERSION = '5a0c9b1e-3a52-4c1b-8b36-5f1d2a3c4e60'

type Filled<T> = { [Key in keyof Required<T>]: NonNullable<T[Key]> }

const EVERY_FIELD: Omit<Filled<WireCitationSource>, 'punkt'> & { is_cited: boolean } = {
  content: '[KB] OIB-RL-2.pdf, p.12',
  url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Paragraf=5',
  title: 'OIB-Richtlinie 2',
  citation_key: 'OIB-RL-2.pdf, p.12',
  collection: 'proj_abc',
  source_type: 'knowledge_layer',
  tool: 'knowledge_search',
  origin: 'kb',
  number: 3,
  document_id: `doc:id:${DOCUMENT}`,
  stored_document_id: DOCUMENT,
  file_name: 'OIB-RL-2.pdf',
  page: 12,
  clause: '3.5.2',
  score: 0.87,
  snippet: 'Brandabschnitte sind so auszubilden, dass …',
  kind: 'building_law',
  shelf: 'project',
  lane: 'building_law_oib',
  lane_label: 'OIB-Richtlinie',
  binding_note: 'in Wien verbindlich erklärt',
  binding_status: 'declared_binding',
  regions: [{ box: [0.1, 0.1, 0.6, 0.7], label: 'Grundriss 1. OG' }],
  project: { id: 'p1', name: 'Haus am Hang', status: 'active', federalStateNote: 'anderes Bundesland' },
  is_cited: false,
  role: 'binding',
  role_qualifier: 'as_amended',
  work_id: 'work:oib-rl-2',
  edition_id: 'edition:oib-rl-2:2023-05',
  designation: 'OIB-RL 2',
  edition_label: 'Ausgabe Mai 2023',
  issuer: 'OIB',
  route: { work_id: 'work:wbtv', designation: 'WBTV', edition_label: '2023', provision: '§ 1' },
  role_since: '2024-02-23',
  as_of: '2026-11-10',
  last_checked_at: '2026-10-30',
  freshness: 'check_due',
  role_labels: ['check_overdue'],
  language: 'de',
  text_status: 'authentic',
  public_url: 'https://www.oib.or.at/richtlinien/',
  site_name: 'OIB',
  retrieved_at: '2026-11-09',
  revision: { index: 'B', date: '2026-10-01' },
  version: { id: VERSION, number: 2, content_hash: 'sha256:abc' },
}

const live = citationFromWire(EVERY_FIELD, { isCited: false, id: 'stored-0', timestamp: WHEN })
const reload = (stored: unknown): CitationSource[] | undefined =>
  decodeCitations(JSON.parse(JSON.stringify(stored)), WHEN)

describe('a citation is the same after a reload as it was in the live answer', () => {
  it('the live citation carries every field, so the comparisons below compare all of them', () => {
    const fields = [...Object.keys(STORED_CITATION_FIELDS), 'line'] as Array<keyof CitationSource>
    expect(fields.filter((field) => live[field] === undefined)).toEqual([])
    expect(Object.keys(live.line!).sort()).toEqual([...CITATION_LINE_KEYS].sort())
    expect(live.project).toEqual(EVERY_FIELD.project as CitationSource['project'])
  })

  it('stored by the browser', () => {
    expect(reload(encodeCitations([live]))).toEqual([live])
  })

  it('stored by the server from the agent’s own sources', () => {
    expect(reload(encodeBackendSources([EVERY_FIELD]))).toEqual([live])
  })

  it('a source only read keeps the project it belongs to and its note', () => {
    const [read] = reload(encodeBackendReadSources([EVERY_FIELD]))!
    expect(read).toMatchObject({
      project: live.project,
      lane: live.lane,
      storedDocumentId: DOCUMENT,
      page: 12,
    })
  })

  it('names every key the agent sends', () => {
    const sent = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL('../../../../../../../tests/fixtures/citation_pipeline/wire_sources.json', import.meta.url)
        ),
        'utf-8'
      )
    ) as Array<Record<string, unknown>>
    const unread = [...new Set(sent.flatMap(Object.keys))].filter((key) => !(key in EVERY_FIELD))
    expect(unread).toEqual([])
  })
})

describe('a malformed field costs that field and never the answer’s sources', () => {
  it('page 0, a title that is no string and an over-long link leave the source standing', () => {
    const wire = {
      ...EVERY_FIELD,
      page: 0,
      title: 7,
      url: `https://example.org/${'a'.repeat(3000)}`,
    } as unknown as WireCitationSource
    const [source] = reload(encodeCitations([citationFromWire(wire)]))!
    expect(source).toMatchObject({ fileName: 'OIB-RL-2.pdf', number: 3 })
    expect([source!.page, source!.title, source!.url]).toEqual([undefined, undefined, undefined])
  })

  it('a row stored with page 0 opens with its other sources', () => {
    const stored = { v: 1, sources: [{ file_name: 'a.pdf', page: 0 }, { file_name: 'b.pdf', page: 2 }] }
    expect(reload(stored)?.map(({ fileName, page }) => [fileName, page])).toEqual([
      ['a.pdf', undefined],
      ['b.pdf', 2],
    ])
  })
})
