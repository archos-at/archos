import { describe, expect, it } from 'vitest'
import type { CadChangeRow } from '@/lib/cad/wire'
import { replacesFormula } from '@/lib/cad/change-effects'
import { alsoChangedOf, decisionOf, type ChangeOnCard } from './change-decision'
import { layerChange } from './composites'
import { anchorsOf, placeLabels, sameElement, wordsAtElements } from './plan-labels'
import { boxOf, frameOf, joinCorners, type PlanShape, type Point } from './plan-shapes'

const box = (left: number, bottom: number, right: number, top: number): Point[] => [
  [left, bottom],
  [right, bottom],
  [right, top],
  [left, top],
]
const shape = (points: Point[], over: Partial<PlanShape> = {}): PlanShape => ({
  guid: null,
  type: 'Wall',
  points,
  closed: true,
  role: 'context',
  ...over,
})
const row = (over: Partial<CadChangeRow>): CadChangeRow => ({
  guid: 'a',
  type: 'Door',
  elementId: 'T-1',
  story: 0,
  action: 'set',
  field: 'Nummer',
  before: '1',
  after: 'T1.01',
  ...over,
})
const frame = (shapes: PlanShape[], zoom?: number) => {
  const found = frameOf(shapes, zoom)
  if (!found) throw new Error('nothing to draw')
  return found
}

describe('the plan of a story', () => {
  it('keeps every point inside the picture, with north at the top, for any size of building', () => {
    for (const size of [3, 20, 400]) {
      const { width, height, at } = frame([shape(box(0, 0, size, size / 2), { role: 'changed' })])
      const drawn = boxOf(box(0, 0, size, size / 2).map(at))
      expect(drawn.left).toBeGreaterThanOrEqual(0)
      expect(drawn.right).toBeLessThanOrEqual(width)
      expect(height).toBeLessThanOrEqual(300)
      expect(at([0, size / 2])[1]).toBeLessThan(at([0, 0])[1])
    }
  })

  it('comes closer when little of a long building changes, and still fills its width', () => {
    const house = shape(box(0, 0, 80, 12))
    const near = frame([house, shape(box(76, 4, 80, 8), { role: 'changed' })])
    expect(near.scale).toBeGreaterThan(frame([house]).scale * 2)
    expect(near.at([80, 0])[0]).toBeCloseTo(near.width - 10)
    expect(near.at([0, 0])[0]).toBeLessThan(0)
  })

  it('has nothing to draw without points', () => {
    expect(frameOf([])).toBeNull()
  })

  it('fills the corner where two walls meet, and leaves a lone wall as it is', () => {
    const [flat, upright, lone] = joinCorners([
      shape(box(0, -0.2, 10, 0.2)),
      shape(box(9.8, 0, 10.2, 8)),
      shape(box(30, 0, 34, 0.4)),
    ])
    expect(boxOf(flat.points).right).toBeCloseTo(10.2)
    expect(boxOf(upright.points).bottom).toBeCloseTo(-0.2)
    expect(lone.points).toEqual(box(30, 0, 34, 0.4))
  })
})

describe('the words in a plan', () => {
  const doors = [0, 6].map((x, index) =>
    shape(box(x, 0, x + 1, 0.2), { guid: `d${index}`, type: 'Door', role: 'changed' })
  )
  const numbers = new Map(doors.map(({ guid }, index) => [sameElement(guid ?? ''), [`T1.0${index}`]]))

  it('writes the number of a door at it, and keeps it the same size when the plan is drawn larger', () => {
    const small = placeLabels(doors, numbers, frame(doors))
    expect([small.labels.length, small.dots.length]).toEqual([2, 0])
    const large = placeLabels(doors, numbers, frame(doors, 2.2), 0.5)
    expect([large.labels.length, large.dots.length]).toEqual([2, 0])
  })

  it('keeps a dot where a number would cover another one', () => {
    const tight = doors.map((one) => ({ ...one, points: box(0, 0, 0.2, 0.2) }))
    const crowd = Array.from({ length: 40 }, (_, index) => ({ ...tight[0], guid: `d${index}` }))
    const same = new Map(crowd.map(({ guid }) => [sameElement(guid), ['T1.01']]))
    expect(placeLabels(crowd, same, frame([...crowd, shape(box(0, 0, 9, 9))], 2.2)).dots.length).toBeGreaterThan(0)
  })

  it('writes a value only where it tells elements apart, and nothing at a deleted one', () => {
    const print = ({ after }: CadChangeRow) => String(after)
    const other = row({ guid: 'b', after: 'T1.02' })
    expect([...wordsAtElements([row({}), other], print).keys()]).toEqual(['A', 'B'])
    expect(wordsAtElements([row({}), row({ guid: 'b' })], print).size).toBe(0)
    expect(wordsAtElements([row({ action: 'delete', after: null }), other], print).size).toBe(1)
  })

  it('names the rooms, the one there is once first, and never under something that is marked', () => {
    const room = (left: number, name: string) =>
      shape(box(left, 0, left + 5, 5), { type: 'Zone', name })
    const rooms = [room(0, 'Zimmer'), room(5, 'Zimmer'), room(10, 'Lift')]
    const view = frame(rooms)
    const free = anchorsOf(rooms, { labels: [], dots: [] }, view)
    expect(free.map(({ name }) => name)).toEqual(['Lift', 'Zimmer', 'Zimmer'])
    const dots = [{ guid: 'd', at: view.at([12.5, 2.5]) }]
    expect(anchorsOf(rooms, { labels: [], dots }, view).map(({ name }) => name)).toEqual(['Zimmer', 'Zimmer'])
  })
})

describe('the build-up of a wall', () => {
  const layers = [{ name: 'Ziegel', thickness: 0.3, core: true }]
  const composites = { alt: { thickness: 0.3, layers }, neu: { thickness: 0.5, layers } }

  it('compares what most walls had with what they get', () => {
    const change = layerChange(
      ['alt', 'fremd', 'alt'].map((before, index) => row({ guid: `${index}`, before, after: 'neu' })),
      composites
    )
    expect([change?.before?.name, change?.after.name]).toEqual(['alt', 'neu'])
  })

  it('lays both cuts on the reference line, and on none that lies outside the wall', () => {
    const section = (before: number) => ({ before: { thickness: 0.3, outerFace: before }, after: { thickness: 0.5, outerFace: 0.2 } })
    const from = (before: number) =>
      layerChange([{ ...row({ before: 'alt', after: 'neu' }), section: section(before) }], composites)
    expect([from(0.1)?.before?.reference, from(0.1)?.after.reference]).toEqual([0.1, 0.2])
    expect(from(0.9)?.before?.reference).toBeNull()
  })

  it('draws nothing when walls get different build-ups, or none is known', () => {
    const two = [row({ after: 'neu' }), row({ guid: 'b', after: 'alt' })]
    expect(layerChange(two, composites)).toBeNull()
    expect(layerChange([row({ after: 'constructor' })], composites)).toBeNull()
  })
})

describe('a change as the server sends it', () => {
  const view = (over: object) =>
    ({ id: 'c', status: 'applied', changes: [row({})], outcome: null, outdatedZones: [], ...over }) as unknown as ChangeOnCard

  it('takes the drawing from the picture it came with', () => {
    const plan = { story: null, storyName: null, shapes: [shape(box(0, 0, 1, 1))] }
    const decision = decisionOf(view({ picture: { plan, plans: [], composites: { neu: { thickness: 1, layers: [] } } } }))
    expect(decision.plans).toEqual([plan])
    expect(Object.keys(decision.composites)).toEqual(['neu'])
  })

  it('draws every story the picture holds', () => {
    const storey = (story: number) => ({ story, storyName: null, shapes: [shape(box(0, 0, 1, 1))] })
    const empty = { story: 3, storyName: null, shapes: [] }
    const picture = { plan: storey(1), plans: [storey(1), storey(2), empty], composites: {} }
    expect(decisionOf(view({ picture })).plans.map(({ story }) => story)).toEqual([1, 2])
  })

  it('takes openings of a changed wall and notes for followers, and nothing else', () => {
    const also = (type: string, action: CadChangeRow['action'] = 'modify') => row({ guid: `${type}-${action}`, type, action })
    const alsoChanged = [also('Window'), also('Door', 'delete'), also('Label'), also('Slab')]
    const types = (on: string) => {
      const { followed, unexpected } = alsoChangedOf(
        view({ changes: [row({ type: on })], outcome: { alsoChanged } })
      )
      return [followed, unexpected].map((rows) => rows.map(({ type }) => type))
    }
    expect(types('Wall')).toEqual([['Window', 'Label'], ['Door', 'Slab']])
    expect(types('Zone')).toEqual([['Label'], ['Window', 'Door', 'Slab']])
  })

  it('counts the elements read back as the server did', () => {
    expect(decisionOf(view({ outcome: { elements: 16, confirmedElements: 15 } })).missing).toBe(1)
  })

  it('knows which elements were missed, once each, and says nothing when one is unnamed', () => {
    const missed = [{ guid: 'a' }, { guid: 'a' }, { guid: 'b' }]
    expect(decisionOf(view({ outcome: { missed } })).unconfirmed).toEqual(['a', 'b'])
    expect(decisionOf(view({ outcome: { missed: [{ guid: null }] } })).unconfirmed).toBeNull()
    expect(decisionOf(view({ outcome: { notConfirmed: [{ guid: 'c' }], missed } })).unconfirmed).toEqual(['c', 'a', 'b'])
  })

  it('tells a formula that is overwritten from one that comes back', () => {
    const calculated = { ...row({}), beforeStatus: 'calculated' as const }
    expect(replacesFormula({ ...calculated, afterStatus: 'own' })).toBe(true)
    expect(replacesFormula({ ...calculated, afterStatus: 'default' })).toBe(false)
    expect(replacesFormula({ ...row({}), beforeCalculated: true })).toBe(true)
    expect(replacesFormula(row({}))).toBe(false)
  })
})
