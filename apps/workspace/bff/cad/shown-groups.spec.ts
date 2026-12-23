import { describe, expect, it, vi } from 'vitest'
import { colorsWithoutElements, namedElements } from './shown-groups'
import { cadShowRequestSchema } from './show-wire'

const guidAt = (at: number) => `AAAAAAAA-0000-4000-8000-${String(at).padStart(12, '0')}`
const RED = '#d92d20'
const groups = (...given: object[]) => cadShowRequestSchema.parse({ groups: given }).groups
const door = (at: number) => ({ guid: guidAt(at), type: 'Door', elementId: null, story: 0, values: {} })

describe('what is shown in the model', () => {
  it('is looked up by what the elements have in common', async () => {
    const readRows = vi.fn(async () => ({ rows: [door(1), door(2)], total: 2 }))
    expect(await namedElements(groups({ types: ['Door'], stories: [0] }), readRows)).toEqual([{ color: RED, guids: [guidAt(1), guidAt(2)], ifcGlobalIds: [] }])
    expect(readRows).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ types: ['Door'], stories: [0], offset: 0 }))
  })

  it('is taken as given where it is named one by one', async () => {
    const readRows = vi.fn()
    expect(await namedElements(groups({ color: '#00ff00', guids: [guidAt(1)] }), readRows)).toEqual([{ color: '#00ff00', guids: [guidAt(1)], ifcGlobalIds: [] }])
    expect(readRows).not.toHaveBeenCalled()
  })

  it('names the color of a group nothing matches', async () => {
    const none = async () => ({ rows: [], total: 0 })
    const marked = await namedElements(groups({ types: ['Door'] }, { color: '#00ff00', guids: [guidAt(1)] }), none)
    expect(colorsWithoutElements(marked)).toEqual([RED])
  })

  it('is read page by page, and refused past what one picture holds', async () => {
    const pages = async ({ offset }: Record<string, unknown>) => ({ rows: offset === 0 ? [door(1), door(2)] : [door(3)], total: 3 })
    expect((await namedElements(groups({ types: ['Door'] }), pages))[0].guids).toHaveLength(3)
    await expect(namedElements(groups({ types: ['Door'] }), async () => ({ rows: [door(1)], total: 2001 }))).rejects.toThrow('2001 match')
  })

  it('may be as many named elements as one picture holds', () => {
    const named = (count: number) => cadShowRequestSchema.safeParse({ groups: [{ guids: Array.from({ length: count }, (_, at) => guidAt(at)) }] }).success
    expect([named(2000), named(2001)]).toEqual([true, false])
  })

  it('says which elements a group means', () => {
    expect(cadShowRequestSchema.safeParse({ groups: [{ color: RED }] }).success).toBe(false)
  })
})
