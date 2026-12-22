import { describe, expect, it, vi } from 'vitest'
import { numberAt, writtenOut } from './numbering'
import { cadChangeProposalSchema, cadNumberingSchema } from './wire'

const [A, B, C] = [1, 2, 3].map((n) => `aaaaaaaa-0000-4000-8000-00000000000${n}`)
const page = (...guids: string[]) => ({ rows: guids.map((guid) => ({ guid: guid.toUpperCase(), type: 'Door', elementId: null, story: 2, values: {} })), total: guids.length })
const numbering = (over: Record<string, unknown> = {}) =>
  cadNumberingSchema.parse({ property: 'General_ElementID', first: 'T-201', types: ['Door'], walk: { startAt: A }, ...over })
const valuesOf = async (one: ReturnType<typeof numbering>, found: Record<string, unknown>) =>
  (await writtenOut([], [one], async () => found)).map(({ guid, value }) => [guid.toLowerCase(), value])

describe('the numbers of a numbering', () => {
  it.each([
    ['T-201', 1, 'T-202'],
    ['02.01', 9, '02.10'],
    ['T-9', 1, 'T-10'],
    ['EG-08-T', 2, 'EG-10-T'],
    ['099', 1, '100'],
  ])('count on from %s', (first, at, expected) => {
    expect(numberAt(first, at)).toBe(expected)
  })

  it('follow the rows of the walk and skip what is excepted', async () => {
    expect(await valuesOf(numbering({ except: [B] }), page(C, B, A))).toEqual([[C, 'T-201'], [A, 'T-202']])
  })

  it('follow the elements as given where no walk is asked for', async () => {
    expect(await valuesOf(numbering({ walk: undefined, guids: [C, A, B] }), page(A, B, C))).toEqual([[C, 'T-201'], [A, 'T-202'], [B, 'T-203']])
  })

  it('ask the program for the elements only, and all at once', async () => {
    const readRows = vi.fn(async () => page(A))
    await writtenOut([], [numbering({ stories: [2] })], readRows)
    expect(readRows).toHaveBeenCalledWith({ types: ['Door'], stories: [2], walk: { startAt: A, direction: 'clockwise' }, limit: 500, offset: 0 })
  })
})

describe('a numbering that cannot be meant', () => {
  it('needs an order and a number to count on from', () => {
    expect(cadNumberingSchema.safeParse({ property: 'General_ElementID', first: 'T-201', types: ['Door'] }).success).toBe(false)
    expect(cadNumberingSchema.safeParse({ property: 'General_ElementID', first: 'T', walk: { startAt: A } }).success).toBe(false)
    expect(cadNumberingSchema.safeParse({ property: 'General_ElementID', first: 'T-1', walk: { startAt: A, startRoom: 'Hall' } }).success).toBe(false)
  })

  it('is refused when it matches nothing or more than one change holds', async () => {
    await expect(writtenOut([], [numbering()], async () => page())).rejects.toThrow('No element matches')
    await expect(writtenOut([], [numbering()], async () => ({ ...page(A), total: 900 }))).rejects.toThrow('900 match')
  })

  it('names both places that set the same property of the same element', async () => {
    const given = [{ guid: B, property: 'General_ElementID', value: 'T-1' }]
    await expect(writtenOut(given, [numbering()], async () => page(A, B))).rejects.toThrow('properties[0] and numbering[0] both set General_ElementID')
    await expect(writtenOut([], [numbering(), numbering()], async () => page(A))).rejects.toThrow('numbering[0] and numbering[1]')
  })

  it('is enough for a change, which needs something to do', () => {
    expect(cadChangeProposalSchema.safeParse({ title: '3 doors', numbering: [numbering()] }).success).toBe(true)
    expect(cadChangeProposalSchema.safeParse({ title: 'Nothing' }).success).toBe(false)
  })
})
