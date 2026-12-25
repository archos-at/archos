// @disk-inputs: ../../configs/knowledge-packs/at.json, ../../configs/knowledge-packs/eu.json, ../../tests/fixtures/base-knowledge/turn_law_austria.json, tests/fixtures/knowledge-context.schema.json
/**
 * @vitest-environment node
 *
 * The knowledge context's contract with the Python tier (ADR-0175): one
 * payload for the law of a site, so one schema, generated from the zod source
 * (`knowledge-context.schema.json`), and one fixture per Austrian Land written
 * by the production resolver from the packs themselves
 * (`tests/fixtures/base-knowledge/turn_law_austria.json`): what an entitled
 * Austrian office's turn carries once the Austria and EU packs are published.
 * The agent's parity test validates the fixture against the schema and parses
 * it without losing a use; the answer suite reads the same file
 * (`evals/turn_census/fixture_law.py`).
 *
 * `task generate` rewrites both; commit them with the change that moved them.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { jsonSchemaDocument } from '@/lib/api/zod-json-schema'
import { graphFromProposals } from '../chain/from-proposals'
import { MAX_PROPOSED_RECORDS, proposeRecordsBodySchema } from '../platform/wire'
import { editionBindingsOf, resolveKnowledgeContext } from './resolve'
import { knowledgeContextSchema } from './wire'

const ROOT = join(process.cwd(), '..', '..')
const FIXTURE = join(ROOT, 'tests', 'fixtures', 'base-knowledge', 'turn_law_austria.json')
const SCHEMA = join(process.cwd(), 'tests', 'fixtures', 'knowledge-context.schema.json')
const DATE = '2026-11-10'
const LANDS = ['AT-1', 'AT-2', 'AT-3', 'AT-4', 'AT-5', 'AT-6', 'AT-7', 'AT-8', 'AT-9'] as const

const pack = (name: string) => {
  const raw = (JSON.parse(readFileSync(join(ROOT, 'configs', 'knowledge-packs', name), 'utf8')) as { records: unknown[] }).records
  const batches: unknown[][] = []
  for (let start = 0; start < raw.length; start += MAX_PROPOSED_RECORDS) batches.push(raw.slice(start, start + MAX_PROPOSED_RECORDS))
  return batches.flatMap((records) => proposeRecordsBodySchema.parse({ records }).records)
}
const graph = graphFromProposals([...pack('eu.json'), ...pack('at.json')])

const OPEN = 'open:DE-NW'
const openGraph = graphFromProposals(
  proposeRecordsBodySchema.parse({
    records: [
      { type: 'territory', id: 'EU', kind: 'union', name: 'EU' },
      { type: 'territory', id: 'DE', kind: 'country', name: 'Deutschland', parents: [{ id: 'EU', validFrom: '1958-01-01' }], coverageLevel: 'open' },
      { type: 'territory', id: 'DE-NW', kind: 'state', name: 'Nordrhein-Westfalen', parents: [{ id: 'DE' }] },
      { type: 'work', key: 'bauo-nrw', kind: 'statute', title: 'Bauordnung NRW', designation: 'BauO NRW', territoryIds: ['DE-NW'] },
      { type: 'work', key: 'hoai', kind: 'ordinance', title: 'Honorarordnung für Architekten und Ingenieure', designation: 'HOAI', territoryIds: ['DE'], connectsBy: ['office_seat', 'client'] },
    ],
  }).records,
)

const contextAt = (territoryId: string, entitled = 'AT', at = graph) =>
  knowledgeContextSchema.parse(
    resolveKnowledgeContext({
      homeCountry: 'AT',
      entitled: new Set(['AT', entitled]),
      released: new Set(['AT', entitled]),
      sites: [{ territoryId, certainty: 'verified', basis: 'project' }],
      graph: at,
      truncated: false,
      date: DATE,
      now: new Date(`${DATE}T12:00:00Z`),
      procedures: [],
      packSeqs: { AT: 1, EU: 1 },
      editionBindings: editionBindingsOf(at, [territoryId.slice(0, 2)]),
    }),
  )

const generated = `${JSON.stringify(
  Object.fromEntries([...LANDS.map((id) => [id, { knowledgeContext: contextAt(id) }]), [OPEN, { knowledgeContext: contextAt('DE-NW', 'DE', openGraph) }]]),
  null,
  2,
)}\n`
const schema = `${JSON.stringify(
  jsonSchemaDocument(
    { KnowledgeContext: knowledgeContextSchema },
    {
      title: 'The knowledge context a turn carries',
      description:
        'Generated from apps/workspace/bff/base-knowledge/context/wire.ts. Do not edit by hand: ' +
        'turn-law.fixture.spec.ts rewrites this file and fails when it is stale.',
    },
  ),
  null,
  2,
)}\n`


describe('the knowledge context’s contract with the Python tier', () => {
  it('reads core coverage, a chain text and named uses in every Land', () => {
    for (const [id, { knowledgeContext }] of Object.entries(JSON.parse(generated) as Record<string, { knowledgeContext: ReturnType<typeof contextAt> }>)) {
      if (id === OPEN) continue
      expect(knowledgeContext.gate.state, id).toBe('core')
      expect(knowledgeContext.text, id).toContain('Building law at this site')
      expect(knowledgeContext.uses.every((use) => 'designation' in use && 'sourceRefs' in use), id).toBe(true)
    }
  })

  it('reads uncurated law, its label and a work bound by the office’s seat where coverage is open', () => {
    const open = (JSON.parse(generated) as Record<string, { knowledgeContext: ReturnType<typeof contextAt> }>)[OPEN].knowledgeContext
    expect(open.gate.state).toBe('open')
    expect(open.uses.find((use) => use.workId === 'work:bauo-nrw')).toMatchObject({ role: 'binding', qualifier: 'uncurated', labels: ['uncurated_source'] })
    expect(open.uses.find((use) => use.workId === 'work:hoai')).toMatchObject({ role: 'information', connectsBy: ['office_seat', 'client'], labels: ['depends_on_connecting_factor'] })
    expect(open.text).toContain('read from an uncurated official source')
  })

  it('names the Bauordnung für Wien by its identifiers at RIS, so a passage read live there finds it', () => {
    const vienna = (JSON.parse(generated) as Record<string, { knowledgeContext: ReturnType<typeof contextAt> }>)['AT-9'].knowledgeContext
    expect(vienna.uses.find((use) => use.workId === 'work:bo-wien')?.sourceRefs).toEqual([
      { scheme: 'eli', value: 'https://www.ris.bka.gv.at/eli/lgbl/WI/1930/11/' },
      { scheme: 'ris_gesetzesnummer', value: '20000006' },
    ])
  })

  it('names the instrument that declares an edition binding and the day that holds from, from the packs', () => {
    const contexts = JSON.parse(generated) as Record<string, { knowledgeContext: ReturnType<typeof contextAt> }>
    const routed = contexts['AT-9'].knowledgeContext.uses.filter((use) => use.via === 'relation' && use.role === 'binding')
    expect(routed.length).toBeGreaterThan(0)
    for (const use of routed) {
      expect(use.route?.designation, use.workId).toBeTruthy()
      expect(use.roleSince, use.workId).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
    for (const { knowledgeContext } of Object.values(contexts)) {
      for (const use of knowledgeContext.uses) {
        if (use.via !== 'relation') expect(use.route, use.workId).toBeNull()
        if (use.role !== 'binding') expect(use.roleSince, use.workId).toBeNull()
      }
    }
  })

  it('names each edition of a guideline a Land makes binding, and the Länder it binds in on the day', () => {
    const contexts = JSON.parse(generated) as Record<string, { knowledgeContext: ReturnType<typeof contextAt> }>
    const editions = contexts['AT-9'].knowledgeContext.editions ?? []
    expect(editions.length).toBeGreaterThan(0)
    const bound = editions.filter((edition) => edition.bindings.length > 0)
    expect(bound.length).toBeGreaterThan(0)
    expect(bound.some((edition) => edition.bindings.some((binding) => binding.territory === 'Wien') && edition.bindings.length > 1)).toBe(true)
    for (const edition of editions) expect(edition.label, edition.editionId).toBeTruthy()
    for (const binding of bound.flatMap((edition) => edition.bindings)) {
      expect(binding.title, binding.workId).toBeTruthy()
      expect(binding.since, binding.workId).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
    expect(contexts[OPEN].knowledgeContext.editions).toBeUndefined()
  })

  it('is the committed fixture', () => {
    expectGenerated(FIXTURE, generated)
  })

  it('is the committed schema', () => {
    expectGenerated(SCHEMA, schema)
  })
})
