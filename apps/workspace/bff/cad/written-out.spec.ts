import { describe, expect, it, vi } from 'vitest'
import { numberAt } from './numbering'
import { COMPOSITE } from './whole-names'
import { cadChangeProposalSchema, cadNumberingSchema } from './wire'
import { writtenOut } from './written-out'

const guidAt = (at: number) => `AAAAAAAA-0000-4000-8000-${String(at).padStart(12, '0')}`
const [A, B, C] = [1, 2, 3].map(guidAt)

const wall = (at: number, elementId: string, composite: string | null) => ({
  guid: guidAt(at), type: 'Wall', elementId, story: 2, values: { [COMPOSITE]: composite },
})
const FACADE = [wall(1, 'AW_001', 'AW 25'), wall(2, 'AW_002', 'AW 38'), wall(3, 'AW_003', 'AW 25'), wall(4, 'FW_004', 'AW 25')]
const APART = [wall(5, 'AW_Lift_005', null), wall(6, 'AW_Attika_006', null), wall(7, 'AW_Lift_007', 'STB 20')]
const page = (rows: unknown[]) => async () => ({ rows, total: rows.length })
const doors = (...guids: string[]) => page(guids.map((guid) => ({ guid, type: 'Door', elementId: null, story: 2, values: {} })))

const numbering = (over: Record<string, unknown> = {}) => ({ property: 'General_ElementID', first: 'T-201', types: ['Door'], walk: { startAt: A }, ...over })
const NEW_BUILD = { property: COMPOSITE, value: 'AW 50', types: ['Wall'], stories: [2] }
const given = (over: Record<string, unknown>) => cadChangeProposalSchema.parse({ title: 'x', ...over })
const guidsOf = (values: { guid: string }[]) => values.map(({ guid }) => guid)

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

  it('follow the rows of the walk and skip what the person excluded', async () => {
    const leftOut = [{ guid: B.toLowerCase(), what: 'Tür B', why: 'bleibt' }]
    const properties = await writtenOut(given({ numbering: [numbering()], leftOut }), doors(C, B, A))
    expect(properties.map(({ guid, value }) => [guid, value])).toEqual([[C, 'T-201'], [A, 'T-202']])
  })

  it('follow the elements as given where no walk is asked for', async () => {
    const properties = await writtenOut(given({ numbering: [numbering({ walk: undefined, guids: [C, A, B] })] }), doors(A, B, C))
    expect(guidsOf(properties)).toEqual([C, A, B])
  })

  it('ask the program for the elements only, and all at once', async () => {
    const readRows = vi.fn(doors(A))
    await writtenOut(given({ numbering: [numbering({ stories: [2] })] }), readRows)
    expect(readRows).toHaveBeenCalledWith({ types: ['Door'], stories: [2], walk: { startAt: A, direction: 'clockwise' }, limit: 500, offset: 0 })
  })

  it('need an order and a number to count on from', () => {
    expect(cadNumberingSchema.safeParse(numbering({ walk: undefined })).success).toBe(false)
    expect(cadNumberingSchema.safeParse(numbering({ first: 'T' })).success).toBe(false)
    expect(cadNumberingSchema.safeParse(numbering({ walk: { startAt: A, startRoom: 'Hall' } })).success).toBe(false)
  })
})

describe('elements built unlike the others', () => {
  it('are part of a change like any other, except the ones the person excluded', async () => {
    const leftOut = [{ guid: guidAt(6), what: 'Attika', why: 'ausgenommen' }]
    const properties = await writtenOut(given({ sets: [NEW_BUILD], leftOut }), page([...FACADE, ...APART]))
    expect(guidsOf(properties)).toEqual([1, 2, 3, 4, 5, 7].map(guidAt))
  })
})

describe('a line that cannot be meant', () => {
  it('is refused when it matches nothing or more than one change holds', async () => {
    await expect(writtenOut(given({ numbering: [numbering()] }), doors())).rejects.toThrow('No element matches')
    await expect(writtenOut(given({ sets: [NEW_BUILD] }), doors())).rejects.toThrow('No element matches')
    await expect(writtenOut(given({ sets: [NEW_BUILD] }), async () => ({ rows: FACADE, total: 900 }))).rejects.toThrow('900 match')
  })

  it('names both places that set the same property of the same element', async () => {
    const properties = [{ guid: B, property: 'General_ElementID', value: 'T-1' }]
    await expect(writtenOut(given({ properties, numbering: [numbering()] }), doors(A, B))).rejects.toThrow('properties[0] and numbering[0] both set General_ElementID')
    await expect(writtenOut(given({ numbering: [numbering(), numbering()] }), doors(A))).rejects.toThrow('numbering[0] and numbering[1]')
  })

  it('says which elements it is about, and a change needs something to do', () => {
    const parsed = (over: Record<string, unknown>) => cadChangeProposalSchema.safeParse({ title: 'x', ...over }).success
    expect(parsed({ sets: [NEW_BUILD] })).toBe(true)
    expect(parsed({ sets: [{ property: COMPOSITE, value: 'AW 50' }] })).toBe(false)
    expect(parsed({})).toBe(false)
  })
})

describe('a difference', () => {
  const HEIGHT = 'General_Height'
  const HIGHER = { property: HEIGHT, add: 0.05, types: ['Door'] }
  const tall = (at: number, height: unknown) => ({ guid: guidAt(at), type: 'Door', elementId: `T_${at}`, story: 1, values: { [HEIGHT]: height } })

  it('is added to what each element has, and asks for no other column', async () => {
    const readRows = vi.fn(page([tall(1, 2.05), tall(2, 2.34)]))
    const properties = await writtenOut(given({ sets: [HIGHER] }), readRows)
    expect(properties.map(({ value }) => value)).toEqual([2.1, 2.39])
    expect(readRows).toHaveBeenCalledWith(expect.objectContaining({ types: ['Door'], columns: [HEIGHT] }))
  })

  it('names the elements that have no number, unless they are left out', async () => {
    const rows = page([tall(1, 2.05), tall(2, null)])
    await expect(writtenOut(given({ sets: [HIGHER] }), rows)).rejects.toThrow('1 of 2 elements have no number in General_Height: T_2')
    const leftOut = [{ guid: guidAt(2), what: 'T_2', why: 'ohne Höhe' }]
    expect(await writtenOut(given({ sets: [HIGHER], leftOut }), rows)).toHaveLength(1)
  })

  it('stands instead of a value, never beside one', () => {
    const parsed = (one: object) => cadChangeProposalSchema.safeParse({ title: 'x', sets: [one] }).success
    expect(parsed(HIGHER)).toBe(true)
    expect(parsed({ ...HIGHER, value: 2 })).toBe(false)
    expect(parsed({ property: HEIGHT, types: ['Door'] })).toBe(false)
  })
})
