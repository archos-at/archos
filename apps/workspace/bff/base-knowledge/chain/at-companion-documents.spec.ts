// @disk-inputs: ../../configs/knowledge-packs/at-companion-documents.json, config/knowledge-releases/**, config/knowledge-releases/at-746.json.gz, config/knowledge-releases/eu-756.json.gz, config/knowledge-releases/manifest.json
/**
 * @vitest-environment node
 *
 * The Begriffsbestimmungen, the Zitierte Normen and the Leitfäden each Land's ordinance names beside the
 * OIB-Richtlinien: a change request of its own for AT. Read here over the Austria and EU releases the platform
 * carries, because the works and editions it names are records of those and not of `at.json`.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_CONTEXT_USES } from '../context/wire'
import { parseManifest } from '../platform/carry-manifest'
import { recordIdOf } from '../platform/records'
import { bundleOf } from '../platform/release-transfer'
import { validateProposal, type KnownRecord } from '../platform/validate'
import { proposeRecordsBodySchema, proposedRecordSchema } from '../platform/wire'
import { graphFromProposals } from './from-proposals'
import { resolveChain } from './resolve'
import { MAX_NAME_CHARS, MAX_SECTION_LINES, renderChainText, roleSinceOf } from './text'

const RELEASES = join(process.cwd(), 'config', 'knowledge-releases')
const manifest = parseManifest(JSON.parse(readFileSync(join(RELEASES, 'manifest.json'), 'utf8')))
const before = manifest.bundles.flatMap((carried) =>
  proposedRecordSchema.array().parse(bundleOf(readFileSync(join(RELEASES, carried.file))).records),
)
const pack = JSON.parse(
  readFileSync(join(process.cwd(), '..', '..', 'configs', 'knowledge-packs', 'at-companion-documents.json'), 'utf8'),
) as { countryId: string; records: unknown[] }
const records = proposedRecordSchema.array().parse(pack.records)

const proposedIds = new Set(records.map(recordIdOf))
const graph = graphFromProposals([...before.filter((record) => !proposedIds.has(recordIdOf(record))), ...records])

const TODAY = '2026-12-17'
const COMPANIONS = {
  terms: 'oib-begriffsbestimmungen',
  standards: 'oib-zitierte-normen',
  guide1: 'oib-rl-1-leitfaden',
  guide2: 'oib-rl-2-leitfaden',
  guide6: 'oib-rl-6-leitfaden',
} as const

function bindingAt(leaf: string, day: string): Record<string, string[]> {
  const uses = resolveChain(graph, leaf, day).uses.filter((use) => use.role === 'binding')
  const found = Object.entries(COMPANIONS).map(([name, work]) => [
    name,
    uses
      .filter((use) => use.workId === `work:${work}`)
      .map((use) => `${use.editionId!.replace(`edition:${work}-`, '')} since ${roleSinceOf(graph, use, graph.editions.get(use.editionId!))}`),
  ])
  return Object.fromEntries(found.filter(([, editions]) => editions!.length > 0))
}

const all = (edition: string) => Object.fromEntries(Object.keys(COMPANIONS).map((name) => [name, [edition]]))

const BINDING_TODAY: Record<string, Record<string, string[]>> = {
  'AT-1': { terms: ['2019 since 2021-04-10'], standards: ['2019 since 2021-04-10'], guide6: ['2025 since 2026-11-05'] },
  'AT-2': all('2023 since 2024-12-31'),
  'AT-3': { terms: ['2023 since 2025-03-20'], standards: ['2023 since 2025-03-20'] },
  'AT-4': {
    terms: ['2019 since 2020-09-01', '2023 since 2025-10-01'],
    standards: ['2019 since 2020-09-01', '2023 since 2025-10-01'],
    guide1: ['2023 since 2025-10-01'],
    guide2: ['2023 since 2025-10-01'],
    guide6: ['2019 since 2020-09-01'],
  },
  'AT-5': { terms: ['2023 since 2026-09-01'], standards: ['2023 since 2026-09-01'] },
  'AT-6': all('2019 since 2020-09-01'),
  'AT-7': {
    terms: ['2025 since 2026-07-16'],
    standards: ['2025 since 2026-07-16'],
    guide1: ['2023 since 2026-07-16'],
    guide2: ['2023 since 2026-07-16'],
    guide6: ['2025 since 2026-07-16'],
  },
  'AT-8': { guide2: ['2019 since 2022-01-01'], guide6: ['2019 since 2022-01-01'] },
  'AT-9': {
    terms: ['2025 since 2026-07-15'],
    standards: ['2025 since 2026-07-15'],
    guide1: ['2023 since 2024-02-23'],
    guide2: ['2023 since 2024-02-23'],
    guide6: ['2025 since 2026-07-15'],
  },
}

describe('the OIB documents each Land names beside the Richtlinien', () => {
  it('is one change request the platform accepts but for its captures, and names only records the release holds', () => {
    expect(pack.countryId).toBe('AT')
    expect(() => proposeRecordsBodySchema.parse({ records: pack.records })).not.toThrow()
    expect(proposedIds.size).toBe(records.length)
    const known = new Map<string, KnownRecord>(before.map((record) => [recordIdOf(record), { type: record.type, countryId: 'AT' }]))
    expect(validateProposal(records, 'AT', known, new Map()).filter((problem) => problem.code !== 'KC-6')).toEqual([])
  })

  it.each(Object.entries(BINDING_TODAY))('%s binds what its ordinance names, since the day it does', (leaf, expected) => {
    expect(bindingAt(leaf, TODAY)).toEqual(expected)
  })

  it('names Graz its Begriffsbestimmungen by the provision, and only guides from the newest edition', () => {
    const uses = resolveChain(graph, 'AT-6', TODAY).uses.filter((use) => use.workId === 'work:oib-begriffsbestimmungen')
    expect(uses.map((use) => [use.editionId, use.role])).toEqual([
      ['edition:oib-begriffsbestimmungen-2019', 'binding'],
      ['edition:oib-begriffsbestimmungen-2025', 'guidance'],
      ['edition:oib-begriffsbestimmungen-2023', 'information'],
    ])
    expect(uses[0]!.route.at(-1)).toMatchObject({
      workId: 'work:stmk-btv',
      mode: 'static_reference',
      provision: '§ 1 Abs. 1 Z 1 lit. b StBTV 2020, LGBl. Nr. 73/2020',
    })
  })

  it('leaves what an ordinance does not name as it was', () => {
    const rolesOf = (leaf: string, work: string) =>
      resolveChain(graph, leaf, TODAY).uses.filter((use) => use.workId === `work:${work}`).map((use) => use.role)
    expect(rolesOf('AT-8', COMPANIONS.terms)).not.toContain('binding')
    expect(rolesOf('AT-8', COMPANIONS.standards)).not.toContain('binding')
    expect(rolesOf('AT-8', COMPANIONS.guide1)).toEqual(['interpretation'])
    expect(rolesOf('AT-5', COMPANIONS.guide1)).toEqual(['interpretation'])
    expect(rolesOf('AT-1', COMPANIONS.guide2)).toEqual(['interpretation'])
  })

  it.each([
    ['AT-2', '2024-12-30', '2024-12-31', ['2019'], ['2023']],
    ['AT-3', '2025-03-19', '2025-03-20', ['2019'], ['2023']],
    ['AT-3', '2026-12-17', '2026-12-18', ['2023'], ['2025']],
    ['AT-4', '2025-09-30', '2025-10-01', ['2019'], ['2019', '2023']],
    ['AT-5', '2026-08-31', '2026-09-01', ['2019'], ['2023']],
    ['AT-7', '2026-07-15', '2026-07-16', ['2019'], ['2025']],
    ['AT-9', '2024-02-22', '2024-02-23', ['2019'], ['2023']],
    ['AT-9', '2026-07-14', '2026-07-15', ['2023'], ['2025']],
  ])('%s changes its Begriffsbestimmungen from %s to %s', (leaf, last, first, held, next) => {
    const editionsOn = (day: string) => (bindingAt(leaf, day).terms ?? []).map((entry) => entry.split(' ')[0])
    expect(editionsOn(last)).toEqual(held)
    expect(editionsOn(first)).toEqual(next)
  })

  it('moves OIB-RL 6 in Niederösterreich to its 2025 edition with the ordinance that moves them', () => {
    const rl6On = (day: string) =>
      resolveChain(graph, 'AT-3', day).uses.filter((use) => use.workId === 'work:oib-rl-6' && use.role === 'binding').map((use) => use.editionId)
    expect(rl6On('2026-12-17')).toEqual(['edition:oib-rl-6-2023'])
    expect(rl6On('2026-12-18')).toEqual(['edition:oib-rl-6-2025'])
  })

  it('fits what a turn carries in every Land', () => {
    for (const leaf of Object.keys(BINDING_TODAY)) {
      const resolved = resolveChain(graph, leaf, TODAY)
      expect(resolved.uses.length, leaf).toBeLessThanOrEqual(MAX_CONTEXT_USES)
      expect(resolved.uses.filter((use) => use.role === 'binding').length, leaf).toBeLessThanOrEqual(MAX_SECTION_LINES)
      expect(renderChainText(graph, resolved, leaf), leaf).toContain('route address „')
    }
    for (const record of records) expect(record.type === 'relation' && record.provision!.length).toBeLessThanOrEqual(MAX_NAME_CHARS)
  })
})
