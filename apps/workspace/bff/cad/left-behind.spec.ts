import { describe, expect, it, vi } from 'vitest'
import { firstOfKind, leftBehind, readLeftBehind } from './left-behind'
import { guidKey } from './change-selection'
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

  it('says nothing where too few others have the new build-up, or the value occurs among them', () => {
    const few = [...MODEL, ...walls(200, 3, 'IW 8', 'EI 15')]
    expect(leftBehind({ key: BUILD, elements: few, written: gets('IW 8', 0) })).toEqual([])
    const mixed = [...MODEL, ...walls(200, 9, 'IW 8', 'EI 15'), ...walls(300, 1, 'IW 8', 'REI 90')]
    expect(leftBehind({ key: BUILD, elements: mixed, written: gets('IW 8', 0) })).toEqual([])
  })

  it('takes no notice of what differs from element to element', () => {
    const numbered = MODEL.map((one, at) => ({ ...one, values: { ...one.values, [FIRE]: 'EI 30', [STORY_TEXT]: `Raum ${at}` } }))
    expect(leftBehind({ key: BUILD, elements: numbered, written: gets('IW 12', 0, 1, 2) })).toEqual([])
  })

  it('names a value the others have left empty, and an empty one they have filled', () => {
    const model = [...walls(0, 10, 'IW 25', 'REI 90'), ...walls(100, 20, 'IW 12', null), ...walls(200, 20, 'IW 8', 'EI 15')]
    expect(leftBehind({ key: BUILD, elements: model, written: gets('IW 12', 0) })).toMatchObject([{ has: 'REI 90', othersHave: null, othersWithIt: 20 }])
    expect(leftBehind({ key: BUILD, elements: model, written: gets('IW 8', 100) })).toMatchObject([{ has: null, othersHave: 'EI 15' }])
  })

  it('still names it when every element with the former build-up changes', () => {
    expect(leftBehind({ key: BUILD, elements: MODEL, written: gets('IW 12', ...Array(10).keys()) })).toMatchObject([{ has: 'REI 90', others: 20 }])
  })

  it('tells what the elements keep where no others have the new build-up', () => {
    const written = gets('IW 40', 0, 1)
    expect(firstOfKind({ key: BUILD, elements: MODEL, written })).toEqual([{ nowLike: 'IW 40', others: 0, changed: 2, kept: [{ property: FIRE, value: 'REI 90', count: 2 }] }])
    expect(firstOfKind({ key: BUILD, elements: MODEL, written: gets('IW 12', 0) })).toEqual([])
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
    expect(await readLeftBehind([row(0, 'IW 12'), row(1, 'IW 12')], readProperties, readRows)).toMatchObject({ leftBehind: [{ property: FIRE }], firstOfKind: [] })
    expect(readRows.mock.calls.map(([asked]) => asked.columns)).toEqual([[BUILD], [BUILD, FIRE]])
    readProperties.mockClear()
    expect(await readLeftBehind([row(0, 'W-1', 'General_ElementID'), row(1, 'W-2', 'General_ElementID')], readProperties, readRows)).toEqual({ leftBehind: [], firstOfKind: [] })
    expect(readProperties).not.toHaveBeenCalled()
  })

  it('reads every property of a few elements only, and counts all of them for what it names', async () => {
    const model = [...walls(0, 300, 'IW 25', 'REI 90', { [STORY_TEXT]: 'OG' }), ...walls(500, 600, 'IW 12', 'EI 30', { [STORY_TEXT]: 'OG' })]
    const row = (at: number): CadChangeRow => ({ guid: guidAt(at), type: 'Wall', elementId: `W-${at}`, story: 2, action: 'set', field: BUILD, before: 'IW 25', after: 'IW 12' })
    const readProperties = async () => ({ properties: [FIRE, STORY_TEXT].map((key) => ({ key, type: 'string', editable: true, calculated: false })) })
    const asked: [string[], number][] = []
    const readRows = async ({ guids, columns, offset }: Record<string, unknown>) => {
      const wanted = model.filter(({ guid }) => !Array.isArray(guids) || guids.includes(guidKey(guid)))
      const rows = wanted.slice(Number(offset), Number(offset) + 500).map((one) => ({ ...one, type: 'Wall', elementId: null, story: 0 }))
      if (offset === 0) asked.push([(columns as string[]).slice(1), wanted.length])
      return { rows, total: wanted.length }
    }
    const { leftBehind: behind } = await readLeftBehind(Array.from({ length: 200 }, (_, at) => row(at)), readProperties, readRows)
    expect(behind).toMatchObject([{ property: FIRE, others: 600, othersWithIt: 600 }])
    expect(behind[0].guids).toHaveLength(200)
    expect(asked).toEqual([[[], 900], [[FIRE, STORY_TEXT], expect.any(Number)], [[FIRE], 900]])
    expect(asked[1][1]).toBeLessThan(121)
  })
})
