import { describe, expect, it } from 'vitest'
import { editionsOn, type EditionBindings } from './resolve'

const held: EditionBindings = {
  editions: [
    { id: 'edition:code-4-2023', workId: 'work:code-4', label: 'Edition May 2023', corpusFiles: ['code-4-2023.pdf'] },
    { id: 'edition:code-4-2019', workId: 'work:code-4', label: 'Edition April 2019', corpusFiles: ['code-4-2019.pdf'] },
  ],
  bindings: [
    { editionId: 'edition:code-4-2019', territoryIds: ['XA-1'], validFrom: '2020-01-01', validTo: '2024-01-01' },
    { editionId: 'edition:code-4-2023', territoryIds: ['XA-1'], validFrom: '2024-01-01', validTo: null },
    { editionId: 'edition:code-4-2023', territoryIds: ['XA-2', 'XA-9'], validFrom: '2023-07-01', validTo: null },
  ],
  territoryNames: new Map([
    ['XA-1', 'North'],
    ['XA-2', 'South'],
  ]),
}

describe('editionsOn', () => {
  it('names where each edition binds on the day, by the territory’s name', () => {
    expect(editionsOn(held, '2026-11-10')).toEqual([
      { editionId: 'edition:code-4-2019', label: 'Edition April 2019', bindingIn: [], corpusFiles: ['code-4-2019.pdf'] },
      { editionId: 'edition:code-4-2023', label: 'Edition May 2023', bindingIn: ['North', 'South', 'XA-9'], corpusFiles: ['code-4-2023.pdf'] },
    ])
  })

  it('reads a binding from its first day up to the day it ends', () => {
    const on = (date: string) => Object.fromEntries(editionsOn(held, date).map((edition) => [edition.editionId, edition.bindingIn]))
    expect(on('2023-12-31')).toEqual({ 'edition:code-4-2019': ['North'], 'edition:code-4-2023': ['South', 'XA-9'] })
    expect(on('2024-01-01')).toEqual({ 'edition:code-4-2019': [], 'edition:code-4-2023': ['North', 'South', 'XA-9'] })
    expect(on('2019-12-31')).toEqual({ 'edition:code-4-2019': [], 'edition:code-4-2023': [] })
  })
})
