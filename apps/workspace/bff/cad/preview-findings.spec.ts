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
const numbered = { given: numbering, values, changes: [row(1), row(2)], alreadySo: 0, takenOutEarlier: [] }

describe('what a preview finds beyond its own elements', () => {
  it('names a number another door has, and none that the change itself frees', async () => {
    const taken = page([door(1, 'T-202'), door(2, 'T-9'), door(3, 'T-201', 3), door(4, 'T-7'), door(5, 'T-7')])
    expect((await previewFindings({ ...numbered, readRows: taken })).doubled).toEqual([{ property: NUMBER, value: 'T-201', names: 'Door T-202 on story 2, Door T-201 on story 3' }])
    expect(await previewFindings({ ...numbered, readRows: page([door(1, 'T-202'), door(2, 'T-201')]) })).toEqual({})
  })

  it('puts elements without a value before all others and counts those it does not name', async () => {
    const sets = given({ sets: [{ property: 'Fire', value: 'EI 90', types: ['Wall'], where: [{ property: 'Area', operator: 'gt', value: 50 }] }] })
    const walls = Array.from({ length: 12 }, (_, at) => ({ ...door(at, null), type: 'Wall', values: { Area: at === 11 ? null : at } }))
    const { notReached } = await previewFindings({ ...numbered, given: sets, values: [], readRows: page(walls) })
    expect(notReached).toMatchObject([{ reached: 0, total: 12, moreElements: 4 }])
    expect(notReached?.[0].others[0]).toMatchObject({ has: { Area: null }, count: 1 })
  })

  it('asks the model nothing where the change says itself which elements it means', async () => {
    const readRows = page([])
    const sets = given({ sets: [{ property: 'Fire', value: 'EI 90', selected: true }, { property: 'Smoke', value: 'S', types: ['Wall'], stories: [2] }] })
    expect(await previewFindings({ ...numbered, given: sets, values: [], alreadySo: 3, readRows })).toEqual({ alreadySo: 3 })
    expect(readRows).not.toHaveBeenCalled()
  })

  it('keeps the preview when the model cannot be compared, and says so', async () => {
    const readRows = vi.fn(async () => Promise.reject(new UpstreamError('The CAD program did not answer.')))
    expect(await previewFindings({ ...numbered, readRows })).toEqual({ notCompared: 'The CAD program did not answer.' })
    expect(readRows).toHaveBeenCalledTimes(1)
  })

  it('counts how often the person took the same value of the same element out', () => {
    const earlier = [[row(1, { after: 'T-5' })], [row(1, { after: 'T-4' }), row(2, { field: 'Fire' })]]
    expect(takenOutBefore([row(1), row(2)], earlier)).toEqual([{ guid: guidAt(1), elementId: 'T-1', type: 'Door', field: NUMBER, wanted: 'T-5', times: 2 }])
  })
})
