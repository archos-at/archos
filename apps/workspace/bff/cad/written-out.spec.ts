import { describe, expect, it } from 'vitest'
import { numberAt } from './numbering'
import { COMPOSITE } from './whole-names'
import { cadChangeProposalSchema } from './wire'
import { writtenOut } from './written-out'

const guidAt = (at: number) => `AAAAAAAA-0000-4000-8000-${String(at).padStart(12, '0')}`
const [A, B, C] = [1, 2, 3].map(guidAt)

const wall = (at: number, composite: string | null) => ({ guid: guidAt(at), type: 'Wall', elementId: `AW_00${at}`, story: 2, values: { [COMPOSITE]: composite } })
const page = (rows: unknown[]) => async () => ({ rows, total: rows.length })
const doors = (...guids: string[]) => page(guids.map((guid) => ({ guid, type: 'Door', elementId: null, story: 2, values: {} })))
const numbering = { property: 'General_ElementID', first: 'T-201', types: ['Door'], walk: { startAt: A } }
const NEW_BUILD = { property: COMPOSITE, value: 'AW 50', types: ['Wall'], stories: [2] }
const given = (over: Record<string, unknown>) => cadChangeProposalSchema.parse({ title: 'x', ...over })

describe('what a change writes out', () => {
  it('numbers on from the first number, in the order of the walk, past what the person excluded', async () => {
    expect([numberAt('T-9', 1), numberAt('02.01', 9)]).toEqual(['T-10', '02.10'])
    const leftOut = [{ guid: B.toLowerCase(), what: 'Tür B', why: 'bleibt' }]
    const properties = await writtenOut(given({ numbering: [numbering], leftOut }), doors(C, B, A))
    expect(properties.map(({ guid, value }) => [guid, value])).toEqual([[C, 'T-201'], [A, 'T-202']])
  })

  it('sets every element that matches except the ones the person excluded', async () => {
    const leftOut = [{ guid: guidAt(2), what: 'Attika', why: 'ausgenommen' }]
    const properties = await writtenOut(given({ sets: [NEW_BUILD], leftOut }), page([wall(1, 'AW 25'), wall(2, null), wall(3, 'STB 20')]))
    expect(properties.map(({ guid }) => guid)).toEqual([guidAt(1), guidAt(3)])
  })

  it('reaches every element a line matches, over as many pages as they fill', async () => {
    const walls = Array.from({ length: 1200 }, (_, at) => wall(at + 1, 'AW 25'))
    const inPages = async ({ limit, offset }: Record<string, unknown>) => ({ rows: walls.slice(Number(offset), Number(offset) + Number(limit)), total: walls.length })
    const properties = await writtenOut(given({ sets: [NEW_BUILD] }), inPages)
    expect(new Set(properties.map(({ guid }) => guid)).size).toBe(1200)
  })

  it('is refused when a line matches nothing or more than one change holds, or two lines set the same value', async () => {
    await expect(writtenOut(given({ sets: [NEW_BUILD] }), doors())).rejects.toThrow('No element matches')
    await expect(writtenOut(given({ sets: [NEW_BUILD] }), async () => ({ rows: [wall(1, 'AW 25')], total: 2900 }))).rejects.toThrow('2900 match')
    const properties = [{ guid: B, property: 'General_ElementID', value: 'T-1' }]
    await expect(writtenOut(given({ properties, numbering: [numbering] }), doors(A, B))).rejects.toThrow('properties[0] and numbering[0] both set General_ElementID')
  })

  it('adds a difference to what each element has, and names the elements that have no number', async () => {
    const HEIGHT = 'General_Height'
    const tall = (at: number, height: unknown) => ({ guid: guidAt(at), type: 'Door', elementId: `T_${at}`, story: 1, values: { [HEIGHT]: height } })
    const higher = given({ sets: [{ property: HEIGHT, add: 0.05, types: ['Door'] }] })
    expect((await writtenOut(higher, page([tall(1, 2.05), tall(2, 2.34)]))).map(({ value }) => value)).toEqual([2.1, 2.39])
    await expect(writtenOut(higher, page([tall(1, 2.05), tall(2, null)]))).rejects.toThrow('1 of 2 elements have no number in General_Height: T_2')
  })
})
