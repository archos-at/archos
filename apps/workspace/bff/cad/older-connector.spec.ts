import { describe, expect, it } from 'vitest'
import { elementSearch } from './older-connector'
import { cadChangeProposalSchema } from './wire'
import { writtenOut } from './written-out'

const NOT_EI_30 = { where: [{ property: 'Fire', operator: 'ne', value: 'EI 30' }] }
const older = async () => ({ rows: [], total: 0 })
const newer = async () => ({ rows: [], total: 0, neIncludesEmpty: true })

describe('a search an older connector answers', () => {
  it('names the property whose elements without a value are missing', async () => {
    const search = elementSearch(older)
    await search.readRows(NOT_EI_30)
    expect(search.missed()).toEqual({ missedWithoutValue: ['Fire'] })
  })

  it('misses nothing on a newer connector, without `ne`, or where only elements with a value were asked for', async () => {
    const withAValue = { where: [...NOT_EI_30.where, { property: 'Fire', operator: 'notEmpty' }] }
    for (const [ask, asked] of [[newer, NOT_EI_30], [older, { types: ['Door'] }], [older, withAValue]] as const) {
      const search = elementSearch(ask)
      expect(await search.readRows(asked)).toEqual({ rows: [], total: 0 })
      expect(search.missed()).toEqual({})
    }
  })

  it('does not let a change claim that nothing matches', async () => {
    const search = elementSearch(older)
    const given = cadChangeProposalSchema.parse({ title: 'x', sets: [{ property: 'Fire', value: 'EI 30', ...NOT_EI_30 }] })
    const refusal = await writtenOut(given, search.readRows).catch(search.explained)
    expect(String(refusal)).toMatch(/No element matches.*INCOMPLETE: `ne` on "Fire"/)
  })
})
