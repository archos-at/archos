// @vitest-environment node
// @disk-inputs: ../../configs/knowledge-packs/at.json, ../../configs/knowledge-packs/eu.json
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { graphFromProposals } from '../chain/from-proposals'
import { proposedRecordSchema } from '../platform/wire'
import { editionBindingsOf, editionsOn, type EditionBindings } from './resolve'

const ORDINANCE = { workId: 'work:bto', designation: 'BTO 2020', title: 'Building Technology Ordinance', provision: '§ 1 Abs. 1 Z 1', sourceUrl: 'https://law.example/bto' }
const ACT = { workId: 'work:act', designation: null, title: 'Building Act', provision: null, sourceUrl: null }

const held: EditionBindings = {
  editions: [
    { id: 'edition:code-4-2023', workId: 'work:code-4', designation: 'Code 4', title: 'Escape', label: 'Edition May 2023', corpusFiles: ['code-4-2023.pdf'] },
    { id: 'edition:code-4-2019', workId: 'work:code-4', designation: 'Code 4', title: 'Escape', label: 'Edition April 2019', corpusFiles: ['code-4-2019.pdf'] },
  ],
  bindings: [
    {
      editionId: 'edition:code-4-2019',
      law: ORDINANCE,
      territoryIds: ['XA-1'],
      validFrom: '2020-01-01',
      validTo: '2024-01-01',
      deviations: [
        { provision: '§ 11 Abs. 2 BTO', validFrom: '2020-01-01', validTo: null },
        { provision: '§ 11 Abs. 2 BTO', validFrom: '2020-01-01', validTo: null },
        { provision: '§ 12 BTO', validFrom: '2022-01-01', validTo: null },
      ],
    },
    { editionId: 'edition:code-4-2023', law: ORDINANCE, territoryIds: ['XA-1'], validFrom: '2024-01-01', validTo: null },
    { editionId: 'edition:code-4-2023', law: ACT, territoryIds: ['XA-2', 'XA-9'], validFrom: '2023-07-01', validTo: null },
  ],
  territoryNames: new Map([
    ['XA-1', 'North'],
    ['XA-2', 'South'],
  ]),
}

describe('editionsOn', () => {
  it('names where each edition binds on the day, by the territory’s name', () => {
    expect(editionsOn(held, '2026-11-10')).toMatchObject([
      { editionId: 'edition:code-4-2019', designation: 'Code 4', title: 'Escape', label: 'Edition April 2019', bindings: [], corpusFiles: ['code-4-2019.pdf'] },
      {
        editionId: 'edition:code-4-2023',
        label: 'Edition May 2023',
        bindings: [{ territory: 'North' }, { territory: 'South' }, { territory: 'XA-9' }],
        corpusFiles: ['code-4-2023.pdf'],
      },
    ])
  })

  it('carries the law that makes it binding, its provision, the first day and the page that states it', () => {
    const [, edition] = editionsOn(held, '2026-11-10')
    expect(edition.bindings[0]).toEqual({
      territory: 'North',
      workId: 'work:bto',
      designation: 'BTO 2020',
      title: 'Building Technology Ordinance',
      address: 'BTO 2020, § 1 Abs. 1 Z 1',
      since: '2024-01-01',
      sourceUrl: 'https://law.example/bto',
    })
  })

  it('leaves out a provision and a page the record does not hold', () => {
    const [, edition] = editionsOn(held, '2026-11-10')
    expect(edition.bindings[1]).toMatchObject({ territory: 'South', designation: null, title: 'Building Act', address: null, sourceUrl: null })
  })

  it('reads a binding from its first day up to the day it ends', () => {
    const on = (date: string) => Object.fromEntries(editionsOn(held, date).map((edition) => [edition.editionId, edition.bindings.map((binding) => binding.territory)]))
    expect(on('2023-12-31')).toEqual({ 'edition:code-4-2019': ['North'], 'edition:code-4-2023': ['South', 'XA-9'] })
    expect(on('2024-01-01')).toEqual({ 'edition:code-4-2019': [], 'edition:code-4-2023': ['North', 'South', 'XA-9'] })
    expect(on('2019-12-31')).toEqual({ 'edition:code-4-2019': [], 'edition:code-4-2023': [] })
  })
})

describe('deviations and interpretations', () => {
  it('names each provision that deviates on the day, once', () => {
    const deviationsOn = (date: string) => editionsOn(held, date).find((edition) => edition.editionId === 'edition:code-4-2019')?.bindings[0]?.deviations
    expect(deviationsOn('2021-06-01')).toEqual(['§ 11 Abs. 2 BTO'])
    expect(deviationsOn('2023-06-01')).toEqual(['§ 11 Abs. 2 BTO', '§ 12 BTO'])
    expect(editionsOn(held, '2026-11-10').find((edition) => edition.editionId === 'edition:code-4-2023')?.bindings[0]).not.toHaveProperty('deviations')
  })

  it('carries the edition a commentary explains', () => {
    const notes = { id: 'edition:notes-2019', workId: 'work:notes', designation: null, title: 'Notes', label: 'Edition April 2019', corpusFiles: [], interprets: 'edition:code-4-2019' }
    expect(editionsOn({ ...held, editions: [...held.editions, notes] }, '2026-11-10').find((edition) => edition.editionId === 'edition:notes-2019')).toMatchObject({ bindings: [], interprets: 'edition:code-4-2019' })
  })
})

const packs = join(process.cwd(), '..', '..', 'configs', 'knowledge-packs')
const records = (name: string) => (JSON.parse(readFileSync(join(packs, name), 'utf8')) as { records: Record<string, unknown>[] }).records
const cite = [{ url: 'https://www.oib.or.at/', note: 'test' }]
const NOTES = [
  { type: 'work', key: 'oib-rl-2-erlaeuterungen', kind: 'commentary', title: 'Erläuterungen zu OIB-Richtlinie 2', territoryIds: ['AT'], citations: cite },
  { type: 'edition', key: 'oib-rl-2-erlaeuterungen-2019', workKey: 'oib-rl-2-erlaeuterungen', label: 'Ausgabe April 2019', issuedOn: '2019-04-12', citations: cite },
  { type: 'edition', key: 'oib-rl-2-erlaeuterungen-2023', workKey: 'oib-rl-2-erlaeuterungen', label: 'Ausgabe Mai 2023', issuedOn: '2023-05-25', citations: cite },
  { type: 'relation', key: 'oib-rl-2-erlaeuterungen-interprets', relationType: 'interprets', from: { type: 'work', key: 'oib-rl-2-erlaeuterungen' }, to: { type: 'work', key: 'oib-rl-2' }, citations: cite },
]
const AUSTRIA = graphFromProposals(proposedRecordSchema.array().parse([...records('eu.json'), ...records('at.json'), ...NOTES]))

describe('editionBindingsOf the Austrian packs', () => {
  const editions = editionsOn(editionBindingsOf(AUSTRIA, ['AT']), '2026-12-19')
  const edition = (id: string) => editions.find((item) => item.editionId === id)

  it('reads Vorarlberg’s section and the paragraphs that deviate from OIB-Richtlinie 2', () => {
    expect(edition('edition:oib-rl-2-2019')?.bindings.find((binding) => binding.territory === 'Vorarlberg')).toMatchObject({
      address: '§ 11 Abs. 1 Vbg. BTV idF LGBl. 67/2021',
      since: '2022-01-01',
      deviations: ['§ 11 Abs. 2 bis 8 Vbg. BTV idF LGBl. 67/2021'],
    })
  })

  it('makes each Erläuterungen edition the interpretation of the edition current when it was written', () => {
    expect(edition('edition:oib-rl-2-erlaeuterungen-2019')).toMatchObject({ bindings: [], interprets: 'edition:oib-rl-2-2019' })
    expect(edition('edition:oib-rl-2-erlaeuterungen-2023')).toMatchObject({ bindings: [], interprets: 'edition:oib-rl-2-2023' })
  })
})
