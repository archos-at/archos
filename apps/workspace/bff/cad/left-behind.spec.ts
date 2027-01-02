import { describe, expect, it, vi } from 'vitest'
import { leftBehind, readLeftBehind } from './left-behind'
import type { CadChangeRow } from './wire'

const BUILD = 'Construction_CompositeName'
const FIRE = 'Brandschutz/Feuerwiderstand'
const STORY_TEXT = 'Büro/Geschoss'
const guidAt = (at: number) => `aaaaaaaa-0000-4000-8000-${String(at).padStart(12, '0')}`
const walls = (from: number, count: number, build: string, fire: string | null, more: Record<string, unknown> = {}) =>
  Array.from({ length: count }, (_, at) => ({ guid: guidAt(from + at), values: { [BUILD]: build, [FIRE]: fire, ...more } }))
const gets = (build: string, ...at: number[]) => new Map(at.map((one) => [guidAt(one), { [BUILD]: build }]))
const MODEL = [...walls(0, 10, 'IW 25', 'REI 90'), ...walls(100, 20, 'IW 12', 'EI 30')]

describe('what a change leaves behind', () => {
  it('names a value that went with the former build-up and that the others with the new one do not have', () => {
    expect(leftBehind({ key: BUILD, elements: MODEL, written: gets('IW 12', 0, 1) })).toEqual([
      { property: FIRE, has: 'REI 90', guids: [guidAt(0), guidAt(1)], othersHave: 'EI 30', othersWithIt: 20, others: 20, nowLike: 'IW 12' },
    ])
  })

  it('says nothing when the change brings the value along', () => {
    const written = new Map([[guidAt(0), { [BUILD]: 'IW 12', [FIRE]: 'EI 30' }]])
    expect(leftBehind({ key: BUILD, elements: MODEL, written })).toEqual([])
  })

  it('says nothing where too few others have the new build-up, or they differ among themselves', () => {
    const few = [...MODEL, ...walls(200, 4, 'IW 8', 'EI 15')]
    expect(leftBehind({ key: BUILD, elements: few, written: gets('IW 8', 0) })).toEqual([])
    const mixed = [...MODEL, ...walls(200, 6, 'IW 8', 'EI 15'), ...walls(300, 6, 'IW 8', 'EI 30')]
    expect(leftBehind({ key: BUILD, elements: mixed, written: gets('IW 8', 0) })).toEqual([])
  })

  it('takes no notice of what varies apart from the build-up', () => {
    const onStories = [...MODEL, ...walls(0, 0, '', '')].map((one, at) => ({ ...one, values: { ...one.values, [FIRE]: 'EI 30', [STORY_TEXT]: `OG ${at % 4}` } }))
    expect(leftBehind({ key: BUILD, elements: onStories, written: gets('IW 12', 0, 1, 2) })).toEqual([])
  })

  it('reads only what somebody enters, and nothing for numbers given one by one', async () => {
    const row = (at: number, after: string, field = BUILD): CadChangeRow => ({ guid: guidAt(at), type: 'Wall', elementId: `W-${at}`, story: 2, action: 'set', field, before: 'IW 25', after })
    const properties = [
      { key: FIRE, type: 'string', editable: true, calculated: false },
      { key: 'General_Thickness', type: 'length', editable: false },
      { key: 'Büro/Kennung', type: 'string', editable: true, calculated: true },
    ]
    const readProperties = vi.fn(async () => ({ properties }))
    const readRows = vi.fn(async (_asked: Record<string, unknown>) => ({ rows: MODEL.map((one) => ({ ...one, type: 'Wall', elementId: null, story: 0 })), total: MODEL.length }))
    expect(await readLeftBehind([row(0, 'IW 12'), row(1, 'IW 12')], readProperties, readRows)).toHaveLength(1)
    expect(readRows.mock.calls[0][0]).toMatchObject({ types: ['Wall'], columns: [BUILD, FIRE] })
    readProperties.mockClear()
    expect(await readLeftBehind([row(0, 'W-1', 'General_ElementID'), row(1, 'W-2', 'General_ElementID')], readProperties, readRows)).toEqual([])
    expect(readProperties).not.toHaveBeenCalled()
  })
})
