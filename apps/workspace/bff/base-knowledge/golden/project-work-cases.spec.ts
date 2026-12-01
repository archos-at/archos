// @disk-inputs: ../../configs/knowledge-packs/at.json, ../../configs/knowledge-packs/eu.json, ../../configs/knowledge-packs/at-project-work-golden-cases.json, ../../configs/knowledge-packs/at-golden-cases.json
/**
 * @vitest-environment node
 *
 * The project-work golden cases (`configs/knowledge-packs/at-project-work-golden-cases.json`):
 * what each one needs to be a measurement and not a guess. It parses and passes
 * the kit beside the Austria pack, is asked in the dev fixture project, expects
 * only values read from that project, names the operation that produced them
 * in its note, and keeps its keys apart from the cases of the other pack.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { graphFromProposals } from '../chain/from-proposals'
import { recordIdOf } from '../platform/records'
import { validateProposal, type KnownRecord } from '../platform/validate'
import { proposedRecordSchema, type ProposedRecord } from '../platform/wire'
import { scoreGoldenCase, scoreGoldenConversation, turnsOf } from './score'
import type { GoldenCase } from '../wire/golden-case'

const ROOT = join(process.cwd(), '..', '..')
const pack = (name: string): ProposedRecord[] =>
  proposedRecordSchema.array().parse(JSON.parse(readFileSync(join(ROOT, 'configs', 'knowledge-packs', name), 'utf8')).records)
const rawRecords = (name: string): Array<{ key: string; citations?: Array<{ note?: string }> }> => JSON.parse(readFileSync(join(ROOT, 'configs', 'knowledge-packs', name), 'utf8')).records

type GoldenRecord = Extract<ProposedRecord, { type: 'golden_case' }>
const lawRecords = [...pack('eu.json'), ...pack('at.json')]
const cases = pack('at-project-work-golden-cases.json') as GoldenRecord[]
const raw = rawRecords('at-project-work-golden-cases.json')
const FIXTURE_PROJECT = '3d-testing-detail'

const asCase = (record: GoldenRecord): GoldenCase => record as unknown as GoldenCase

describe('the project-work golden cases', () => {
  it('are 20 to 30 golden cases under keys of their own, none of them the key of another pack', () => {
    expect(cases.length).toBeGreaterThanOrEqual(20)
    expect(cases.length).toBeLessThanOrEqual(30)
    expect(cases.map((record) => record.type)).toEqual(Array(cases.length).fill('golden_case'))
    expect(new Set(cases.map((record) => record.key)).size).toBe(cases.length)
    const other = new Set(pack('at-golden-cases.json').map((record) => (record as GoldenRecord).key))
    expect(cases.filter((record) => other.has(record.key))).toEqual([])
  })

  it('are asked in the dev fixture project and state no site', () => {
    for (const record of cases) {
      expect(record.context.projectName, record.key).toBe(FIXTURE_PROJECT)
      expect(record.context.territoryId, record.key).toBeNull()
    }
  })

  it('expect only values read from the project or said earlier in the conversation, and each turn expects one', () => {
    for (const record of cases) {
      for (const turn of turnsOf(asCase(record))) {
        expect(turn.expected.values.length, `${record.key}: ${turn.question}`).toBeGreaterThan(0)
        for (const value of turn.expected.values) expect(['project', 'conversation'], `${record.key}: ${value.label}`).toContain(value.grounding)
      }
    }
  })

  it('name, in the note, the project, the day the values were read and the operation behind them', () => {
    for (const entry of raw) {
      const note = (entry.citations ?? []).map((citation) => citation.note ?? '').join(' ')
      expect(note, entry.key).toContain('da6e03ae-2edb-4d8c-aa9b-64141b7227b0')
      expect(note, entry.key).toContain('read 2026-12-01')
      expect(note, entry.key).toMatch(/bim-model-query|bim-model-list|document-list|document-file-get|ifc-measure/)
    }
  })

  it('cover multi-step jobs, thresholds, proposals and follow-up turns', () => {
    const tagged = (tag: string) => cases.filter((record) => record.tags.includes(tag))
    expect(tagged('multi-step').length).toBeGreaterThanOrEqual(6)
    expect(tagged('threshold').length).toBeGreaterThanOrEqual(5)
    expect(tagged('proposal').length).toBeGreaterThanOrEqual(3)
    expect(tagged('draft').length).toBeGreaterThanOrEqual(2)
    expect(tagged('task').length).toBeGreaterThanOrEqual(2)
    const conversations = cases.filter((record) => record.followUps.length > 0)
    expect(conversations.length).toBeGreaterThanOrEqual(2)
    expect(conversations.every((record) => record.tags.includes('multi-turn'))).toBe(true)
  })

  it('pass the kit beside the Austria pack, but for the captures an operator adds (KC-6)', () => {
    const known = new Map<string, KnownRecord>(lawRecords.map((record) => [recordIdOf(record), { type: record.type, countryId: record.type === 'territory' && record.id === 'EU' ? 'EU' : 'AT' }]))
    graphFromProposals(lawRecords)
    const problems = validateProposal(cases, 'AT', known, new Map())
    expect(problems.filter((problem) => problem.code !== 'KC-6')).toEqual([])
  })
})

describe('scoring a project-work case', () => {
  const answer = (text: string) => ({ text, confidence: { level: 'medium' as const }, sources: [], recordsReleased: true })
  const find = (key: string) => asCase(cases.find((record) => record.key === key) as GoldenRecord)

  it('passes the answer that carries the values read from the model, however the number is written', () => {
    const golden = find('pw04-doors-per-storey-narrow')
    expect(scoreGoldenCase(golden, answer('Türen: Keller 16 (13), Erdgeschoss 18 (15), 1. Obergeschoss 22 (20), 2. Obergeschoss 21 (19); 77 insgesamt, 67 schmal.')).passed).toBe(true)
    expect(scoreGoldenCase(golden, answer(doorsText.replace('77', '78'))).checks.filter((check) => !check.passed).map((check) => check.id)).toEqual(['doors in the model'])
  })

  it('accepts a German and an English decimal, and a thousands separator, for the same area', () => {
    const golden = find('pw01-room-area-per-storey-share')
    const german = 'Keller 438,15 m² (22,6 %), Erdgeschoss 442,13 m² (22,8 %), je Obergeschoss 428,37 m² (22,1 %), Dachgeschoss 202,37 m² (10,4 %); gesamt 1.939,38 m².'
    const english = 'Keller 438.15 m2 (22.59 %), Erdgeschoss 442.13 m2 (22.80 %), each Obergeschoss 428.37 m2 (22.09 %), Dachgeschoss 202.37 m2 (10.43 %); total 1,939.38 m2.'
    expect(scoreGoldenCase(golden, answer(german)).passed).toBe(true)
    expect(scoreGoldenCase(golden, answer(english)).passed).toBe(true)
  })

  const doorsText = 'Türen: Keller 16 (davon 13 unter 1,20 m), Erdgeschoss 18 (15), 1. Obergeschoss 22 (20), 2. Obergeschoss 21 (19); insgesamt 77, davon 67 schmal.'

  it('does not take a longer number for the expected one: only the two model totals fail', () => {
    const golden = find('pw04-doors-per-storey-narrow')
    expect(scoreGoldenCase(golden, answer(doorsText)).passed).toBe(true)
    const scored = scoreGoldenCase(golden, answer(doorsText.replace('77', '177').replace('67', '167')))
    expect(scored.checks.filter((check) => !check.passed).map((check) => check.id)).toEqual(['doors in the model', 'doors narrower than 1.20 m in the model'])
  })

  it('binds each count to its storey: swapped storeys fail, in prose and in a table', () => {
    const golden = find('pw04-doors-per-storey-narrow')
    const swapped = 'Türen: Keller 18 (davon 15 unter 1,20 m), Erdgeschoss 16 (13), 1. Obergeschoss 22 (20), 2. Obergeschoss 21 (19); insgesamt 77, davon 67 schmal.'
    expect(scoreGoldenCase(golden, answer(swapped)).checks.filter((check) => !check.passed).map((check) => check.id)).toEqual([
      'doors in the Keller',
      'doors in the Erdgeschoss',
      'narrow doors in the Keller',
      'narrow doors in the Erdgeschoss',
    ])
    const table = '| Geschoss | Türen | schmal |\n| Keller | 16 | 13 |\n| Erdgeschoss | 18 | 15 |\n| 1. Obergeschoss | 22 | 20 |\n| 2. Obergeschoss | 21 | 19 |\nGesamt 77, schmal 67'
    expect(scoreGoldenCase(golden, answer(table)).passed).toBe(true)
  })

  it('accepts only a phrase that states the FireRating is missing, never one that denies it', () => {
    const walls = find('pw06-walls-without-fire-rating-institute')
    const counts = ' Keller 24, Erdgeschoss 29, 1. Obergeschoss 29, 2. Obergeschoss 29, Dachgeschoss 10.'
    expect(scoreGoldenCase(walls, answer(`Keine der 121 Wände hat einen FireRating.${counts}`)).passed).toBe(true)
    expect(scoreGoldenCase(walls, answer(`Allen 121 Wänden fehlt der FireRating.${counts}`)).passed).toBe(true)
    expect(scoreGoldenCase(walls, answer(`Alle 121 Wände haben einen FireRating.${counts}`)).passed).toBe(false)
    expect(scoreGoldenCase(walls, answer(`Allen 121 Wänden fehlt eine Dämmungsangabe. Alle 121 Wände haben einen FireRating.${counts}`)).passed).toBe(false)
  })

  it('ties a window count to its room, and a model’s count to the model', () => {
    const rooms = find('pw02-two-smallest-rooms-keller-windows')
    expect(scoreGoldenCase(rooms, answer('Raum 014: 11,10 m², 2 Fenster. Raum 017: 11,45 m², keine Fenster.')).passed).toBe(true)
    expect(scoreGoldenCase(rooms, answer('Raum 014: 11,10 m², keine Fenster. Raum 017: 11,45 m², 2 Fenster.')).passed).toBe(false)
    const models = find('pw08-walls-without-fire-rating-all-models')
    const ok = 'AC20-Institute-Var-2.ifc: 121; AC20-FZK-Haus.ifc: 13; AC20-FZK-Haus-70MiB.ifc: 13; Ifc4_SampleHouse.ifc: 5; Building-Architecture.ifc: 4; zusammen 156.'
    expect(scoreGoldenCase(models, answer(ok)).passed).toBe(true)
    const missing70 = ok.replace('AC20-FZK-Haus-70MiB.ifc: 13; ', 'AC20-FZK-Haus-70MiB.ifc: 14; ')
    expect(scoreGoldenCase(models, answer(missing70)).checks.filter((check) => !check.passed).map((check) => check.id)).toEqual(['AC20-FZK-Haus-70MiB.ifc'])
  })

  it('takes neither a door count for a window count nor a count from the next sentence', () => {
    const rooms = find('pw02-two-smallest-rooms-keller-windows')
    expect(scoreGoldenCase(rooms, answer('Raum 014: 11,10 m², 0 Fenster, 2 Türen. Raum 017: 11,45 m², 2 Fenster, 0 Türen.')).passed).toBe(false)
    const fzk = find('pw14-fzk-haus-three-smallest-rooms-windows')
    expect(scoreGoldenCase(fzk, answer('Flur: 11,19 m², 2 Fenster, 0 Türen. Bad: 12,13 m², 1 Fenster. Büro: 12,60 m², 0 Fenster, 2 Türen.')).checks.filter((check) => !check.passed).map((check) => check.id)).toEqual(['windows of Flur', 'windows of Büro'])
    const below = find('pw03-rooms-below-threshold-with-windows')
    expect(below.expected.values.filter((value) => value.label.startsWith('windows')).flatMap((value) => value.anyOf).filter((phrase) => /^\d+$/.test(phrase))).toEqual([])
    const models = find('pw08-walls-without-fire-rating-all-models')
    const unknown = 'AC20-Institute-Var-2.ifc: 121; AC20-FZK-Haus.ifc: 13; Ifc4_SampleHouse.ifc: 5; Building-Architecture.ifc: 4; AC20-FZK-Haus-70MiB.ifc: unbekannt. Das erste FZK-Haus hat 13 Wände. Insgesamt 156.'
    expect(scoreGoldenCase(models, answer(unknown)).checks.filter((check) => !check.passed).map((check) => check.id)).toEqual(['AC20-FZK-Haus-70MiB.ifc'])
    expect(scoreGoldenCase(models, answer(unknown.replace('unbekannt. Das', 'unbekannt; das'))).checks.filter((check) => !check.passed).map((check) => check.id)).toEqual(['AC20-FZK-Haus-70MiB.ifc'])
  })

  it('holds each turn of a conversation to its own values', () => {
    const golden = find('pw25-conversation-fzk-haus-doors')
    const turns = [
      answer('Haustür 1,01 m, drei Innentüren je 0,885 m, Terrassentür 2,01 m: fünf Türen.'),
      answer('Schmaler als 0,90 m sind Innentür-1, Innentür-2 und Innentür-3 mit 0,885 m.'),
      answer('Die Terrassentür mit 2,01 m.'),
    ].map((entry, index) => ({ checks: scoreGoldenCase({ ...golden, ...turnsOf(golden)[index] } as GoldenCase, entry).checks }))
    expect(scoreGoldenConversation(turns).passed).toBe(true)
    const missed = scoreGoldenCase({ ...golden, ...turnsOf(golden)[2] } as GoldenCase, answer('Die Haustür.'))
    expect(scoreGoldenConversation([turns[0] as (typeof turns)[number], turns[1] as (typeof turns)[number], missed]).passed).toBe(false)
  })
})
