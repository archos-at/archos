import { describe, expect, it, vi } from 'vitest'
import { UpstreamError } from '@/lib/api/errors'
import { previewFindings, takenOutBefore } from './preview-findings'
import { cadChangeProposalSchema, type CadChangeRow } from './wire'

const guidAt = (at: number) => `aaaaaaaa-0000-4000-8000-${String(at).padStart(12, '0')}`
const NUMBER = 'General_ElementID'
const given = (over: Record<string, unknown>) => cadChangeProposalSchema.parse({ title: 'x', ...over })
const door = (at: number, number: string | null, story = 2) => ({ guid: guidAt(at), type: 'Door', elementId: number, story, values: { [NUMBER]: number } })
const page = (rows: unknown[]) => vi.fn(async (_asked: Record<string, unknown>) => ({ rows, total: rows.length }))
const row = (at: number, over: Partial<CadChangeRow> = {}): CadChangeRow => ({
  guid: guidAt(at), type: 'Door', elementId: `T-${at}`, story: 2, action: 'set', field: NUMBER, before: null, after: 'x', ...over,
})
const numbering = given({ numbering: [{ property: NUMBER, first: 'T-201', guids: [guidAt(1), guidAt(2)] }] })
const values = [1, 2].map((at) => ({ guid: guidAt(at), property: NUMBER, value: `T-20${at}` }))
const numbered = { given: numbering, values, changes: [row(1), row(2)], alreadySo: 0, takenOutEarlier: [], readProperties: async () => ({ properties: [] }) }

describe('what a preview finds beyond its own elements', () => {
  it('names a number another door has, and none that the change itself frees', async () => {
    const taken = page([door(1, 'T-202'), door(2, 'T-9'), door(3, 'T-201', 3), door(4, 'T-7'), door(5, 'T-7')])
    expect((await previewFindings({ ...numbered, readRows: taken })).doubled).toEqual([{ property: NUMBER, value: 'T-201', names: 'Door T-202 story 2, Door T-201 story 3' }])
    expect(await previewFindings({ ...numbered, readRows: page([door(1, 'T-202'), door(2, 'T-201')]) })).toEqual({})
  })

  it('expects numbers to come back on another story where the office starts anew there', async () => {
    const perStory = [door(1, 'a'), door(2, 'b'), door(3, 'T-201', 3), door(4, 'T-202', 3), door(5, 'T-201', 4)]
    expect(await previewFindings({ ...numbered, readRows: page(perStory) })).toEqual({})
    expect((await previewFindings({ ...numbered, readRows: page([...perStory, door(6, 'T-202')]) })).doubled).toMatchObject([{ value: 'T-202', names: 'Door b story 2, Door T-202 story 2' }])
  })

  it('names elements a condition could not judge, and only counts those it rules out', async () => {
    const line = (where: unknown[]) => given({ sets: [{ property: 'Fire', value: 'EI 90', types: ['Wall'], where }] })
    const found = (where: unknown[], has: unknown[]) =>
      previewFindings({ ...numbered, given: line(where), values: [], readRows: page(has.map((value, at) => ({ ...door(at, `W-${at}`), type: 'Wall', values: { P: value } }))) })
    const outside = { property: 'P', operator: 'eq', value: 'Außen' }
    expect((await found([outside], ['Innen', null, 'Innen'])).notReached).toMatchObject([{ reached: 0, total: 3, by: ['P'], others: [{ has: [null], count: 1, names: 'W-1' }, { has: ['Innen'], count: 2 }] }])
    expect(await found([{ property: 'P', operator: 'gt', value: 50 }], [1, 2, 3])).toEqual({})
    expect((await found([{ property: 'P', operator: 'gt', value: 50 }], [1, 2, null])).notReached).toMatchObject([{ total: 3, others: [{ has: [null], count: 1, names: 'W-2' }] }])
    expect(await found([outside, { property: 'P', operator: 'notEmpty' }], ['Innen', null])).toEqual({})
  })

  it('asks the model nothing where the change says itself which elements it means', async () => {
    const readRows = page([])
    const sets = given({ sets: [{ property: 'Fire', value: 'EI 90', selected: true }, { property: 'Smoke', value: 'S', types: ['Wall'], stories: [2] }] })
    expect(await previewFindings({ ...numbered, given: sets, values: [], alreadySo: 3, readRows })).toEqual({ alreadySo: 3 })
    expect(readRows).not.toHaveBeenCalled()
  })

  it('keeps the preview when the model cannot be compared, and stops only when nobody waits any more', async () => {
    const readRows = vi.fn(async () => Promise.reject(new UpstreamError('The CAD program did not answer.')))
    expect(await previewFindings({ ...numbered, readRows })).toEqual({ notCompared: 'no_answer' })
    expect(readRows).toHaveBeenCalledTimes(1)
    expect(await previewFindings({ ...numbered, readRows: async () => ({ rows: [door(1, 'a')], total: 2900 }) })).toEqual({ notCompared: 'too_many' })
    await expect(previewFindings({ ...numbered, readRows, signal: AbortSignal.abort() })).rejects.toThrow('did not answer')
  })

  it('counts how often the person took the same value of the same element out', () => {
    const earlier = [[row(1)], [row(1), row(2, { after: 'other' })]]
    expect(takenOutBefore([row(1), row(2)], earlier)).toEqual([{ guid: guidAt(1), elementId: 'T-1', wanted: 'x', times: 2 }])
  })

  it('recalls what the person took out only where a search found it again, not where they name it', async () => {
    const again = (line: Record<string, unknown>) =>
      previewFindings({ ...numbered, given: given({ sets: [{ property: NUMBER, value: 'x', ...line }] }), values: [], changes: [row(1)], takenOutEarlier: [[row(1)]], readRows: page([]) })
    expect((await again({ types: ['Door'], stories: [2] })).takenOutBefore).toHaveLength(1)
    expect(await again({ guids: [guidAt(1)] })).toEqual({})
    expect(await again({ selected: true })).toEqual({})
  })
})
