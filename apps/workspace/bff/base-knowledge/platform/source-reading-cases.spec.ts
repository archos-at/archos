import { describe, expect, it } from 'vitest'
import { proposedRecordSchema } from './wire'
import type { ReleaseBundle } from './release-wire'
import { handWrittenCases, sourceReadingCases } from './source-reading-cases'

const CAPTURE = '00000000-0000-4000-8000-000000000001'
const PAGE = 'Overview. Region North | in force since 10 April 2021. Region South | in force since 1 July 2023. Edition 2019 of the guideline, issued 12 April 2019.'
const cite = (quote: string) => [{ sourceId: 'source:official', captureId: CAPTURE, quote, retrievedAt: '2026-01-01T00:00:00.000Z' }]
const binds = (region: string, validFrom: string, quote: string) => ({
  type: 'relation',
  key: `${region}-guideline`,
  relationType: 'makes_binding',
  mode: 'declared',
  from: { type: 'work', key: `${region}-law` },
  to: { type: 'edition', key: 'guideline-2019' },
  provision: `${region} § 1`,
  validFrom,
  citations: cite(quote),
})
const records = [
  { type: 'edition', key: 'guideline-2019', workKey: 'guideline', label: 'Edition 2019', issuedOn: '2019-04-12', citations: cite('Edition 2019 of the guideline, issued 12 April 2019') },
  binds('north', '2021-04-10', 'Region North | in force since 10 April 2021'),
  binds('south', '2023-07-01', '1 July 2023'),
].map((record) => proposedRecordSchema.parse(record))

const bundle = {
  records,
  captures: [{ captureId: CAPTURE, url: 'https://law.example.org/a', finalUrl: null, text: PAGE }],
} as unknown as ReleaseBundle

describe('sourceReadingCases', () => {
  const { cases, tooShort } = sourceReadingCases(bundle)
  const north = cases.filter((one) => one.entry.id === 'relation:north-guideline')

  it('takes a released entry as right, and leaves out one whose quote is too short to be read', () => {
    expect(cases.filter((one) => one.mistake === null).map((one) => one.entry.id)).toEqual(['edition:guideline-2019', 'relation:north-guideline'])
    expect(tooShort).toEqual(['relation:south-guideline'])
  })

  it('changes a wrong entry in one point and shows the reader the same sources', () => {
    const [right, ...wrong] = north
    expect(wrong.map((one) => one.mistake)).toEqual(['another_date', 'another_place', 'another_force'])
    expect(wrong[0]!.entry.claims).toEqual({ ...right!.entry.claims, validFrom: '2023-07-01' })
    expect(wrong[1]!.entry.claims).toEqual({ ...right!.entry.claims, fromId: 'work:south-law', provision: 'south § 1' })
    for (const one of wrong) expect(one.sources).toEqual(right!.sources)
  })
})

describe('handWrittenCases', () => {
  const statement = { mistake: 'condition_unsaid' as const, page: 'law.example.org', quote: 'Region North | in force since 10 April 2021', question: 'Since when?', right: 'In the north since 10 April 2021', wrong: 'Since 10 April 2021 everywhere', unseen: true }

  it('pairs the right statement with the wrong one over the same page, and leaves only the statement to the source', () => {
    const [right, wrong] = handWrittenCases([bundle], { statements: [statement], rows: [] })
    expect([right!.mistake, wrong!.mistake]).toEqual([null, 'condition_unsaid'])
    expect([right!.unseen, wrong!.unseen]).toEqual([true, true])
    expect(wrong!.sources).toEqual(right!.sources)
    expect(wrong!.entry.claims).not.toEqual(right!.entry.claims)
    expect(Object.keys(right!.entry.claims).filter((claim) => !right!.entry.set_by_the_office.includes(claim))).toEqual(['expected'])
  })

  it('refuses a quote no released page holds any more', () => {
    expect(() => handWrittenCases([bundle], { statements: [{ ...statement, quote: 'Region East | in force since 2 May 2020' }], rows: [] })).toThrow(/no released page holds/)
  })
})
