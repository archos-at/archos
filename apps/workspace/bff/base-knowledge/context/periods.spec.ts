import { describe, expect, it } from 'vitest'
import { editionBoundOn } from '../time/bound-edition'
import { dayBefore } from './periods'
import { editionsOn, type EditionBindings } from './resolve'

const law = (provision: string) => ({ workId: 'work:bto', designation: 'BTO', title: 'Building Technology Ordinance', provision, sourceUrl: null })

const held: EditionBindings = {
  editions: [
    { id: 'edition:code-2-2019', workId: 'work:code-2', designation: 'Code 2', title: 'Fire', label: 'Edition April 2019', corpusFiles: [] },
    { id: 'edition:code-2-2023', workId: 'work:code-2', designation: 'Code 2', title: 'Fire', label: 'Edition May 2023', corpusFiles: [] },
  ],
  bindings: [
    { editionId: 'edition:code-2-2019', law: law('§ 38 idF 61/2020'), territoryIds: ['XA-7'], validFrom: '2020-06-01', validTo: '2022-12-21' },
    { editionId: 'edition:code-2-2019', law: law('§ 38 idF 102/2022'), territoryIds: ['XA-7'], validFrom: '2022-12-21', validTo: '2026-07-16' },
    {
      editionId: 'edition:code-2-2023',
      law: law('§ 43'),
      territoryIds: ['XA-7'],
      validFrom: '2026-07-16',
      validTo: '2027-01-01',
      transition: { pending: 'keep_earlier', pendingOn: '2026-07-07', provision: '§ 46 Abs. 4' },
    },
    { editionId: 'edition:code-2-2023', law: law('§ 43 idF 9/2027'), territoryIds: ['XA-7'], validFrom: '2027-01-01', validTo: null },
  ],
  territoryNames: new Map([['XA-7', 'West']]),
}

const edition = (id: string, date: string) => editionsOn(held, date).find((item) => item.editionId === id)

describe('the periods an edition binds in', () => {
  it('names the last day an edition binds, the day before the record’s end', () => {
    expect(dayBefore('2026-07-16')).toBe('2026-07-15')
    expect(dayBefore('2025-03-01')).toBe('2025-02-28')
  })

  it('dates a binding from the first day of its unbroken run to its last, whichever law carries each part', () => {
    expect(edition('edition:code-2-2019', '2026-03-01')?.bindings).toMatchObject([
      { territory: 'West', address: 'BTO, § 38 idF 102/2022', since: '2020-06-01', until: '2026-07-15' },
    ])
    expect(edition('edition:code-2-2019', '2021-01-01')?.bindings).toMatchObject([{ address: 'BTO, § 38 idF 61/2020', since: '2020-06-01', until: '2026-07-15' }])
  })

  it('carries every period not in force on the day, ended or to come, each with its own first and last day', () => {
    expect(edition('edition:code-2-2019', '2026-03-01')?.periods).toMatchObject([{ address: 'BTO, § 38 idF 61/2020', since: '2020-06-01', until: '2022-12-20' }])
    expect(edition('edition:code-2-2023', '2026-03-01')).toMatchObject({
      bindings: [],
      periods: [
        { address: 'BTO, § 43', since: '2026-07-16', until: '2026-12-31' },
        { address: 'BTO, § 43 idF 9/2027', since: '2027-01-01' },
      ],
    })
    expect(edition('edition:code-2-2023', '2026-03-01')?.periods?.[1]).not.toHaveProperty('until')
  })

  it('carries no periods when every binding holds on the day', () => {
    expect(edition('edition:code-2-2019', '2021-01-01')?.periods).toHaveLength(1)
    expect(edition('edition:code-2-2023', '2027-06-01')?.periods).toHaveLength(1)
    expect(edition('edition:code-2-2023', '2027-06-01')?.bindings[0]).not.toHaveProperty('until')
  })

  it('carries what the relation that started an edition says of pending procedures, on every later day of its run', () => {
    const rule = { pending: 'keep_earlier', pendingOn: '2026-07-07', provision: '§ 46 Abs. 4' }
    expect(edition('edition:code-2-2023', '2026-08-01')?.bindings[0]).toMatchObject({ since: '2026-07-16', transition: rule })
    expect(edition('edition:code-2-2023', '2027-06-01')?.bindings[0]).toMatchObject({ address: 'BTO, § 43 idF 9/2027', since: '2026-07-16', transition: rule })
    expect(edition('edition:code-2-2023', '2026-03-01')?.periods?.[0]).toMatchObject({ since: '2026-07-16', transition: rule })
    expect(edition('edition:code-2-2019', '2026-03-01')?.bindings[0]).not.toHaveProperty('transition')
  })

  it('answers edition-as-of with the whole run, its end exclusive, and the law of the day', () => {
    expect(editionBoundOn(held, 'work:code-2', ['XA-7', 'XA'], '2026-03-01')).toMatchObject({
      status: 'determined',
      edition: { id: 'edition:code-2-2019', inForceFrom: '2020-06-01', inForceTo: '2026-07-16' },
      boundBy: [{ provision: '§ 38 idF 102/2022' }],
    })
  })
})
