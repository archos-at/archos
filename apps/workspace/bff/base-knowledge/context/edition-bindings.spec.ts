import { describe, expect, it } from 'vitest'
import { editionsOn, type EditionBindings } from './resolve'

const ORDINANCE = { workId: 'work:bto', designation: 'BTO 2020', title: 'Building Technology Ordinance', provision: '§ 1 Abs. 1 Z 1', sourceUrl: 'https://law.example/bto' }
const ACT = { workId: 'work:act', designation: null, title: 'Building Act', provision: null, sourceUrl: null }

const held: EditionBindings = {
  editions: [
    { id: 'edition:code-4-2023', workId: 'work:code-4', designation: 'Code 4', title: 'Escape', label: 'Edition May 2023', corpusFiles: ['code-4-2023.pdf'] },
    { id: 'edition:code-4-2019', workId: 'work:code-4', designation: 'Code 4', title: 'Escape', label: 'Edition April 2019', corpusFiles: ['code-4-2019.pdf'] },
  ],
  bindings: [
    { editionId: 'edition:code-4-2019', law: ORDINANCE, territoryIds: ['XA-1'], validFrom: '2020-01-01', validTo: '2024-01-01' },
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
