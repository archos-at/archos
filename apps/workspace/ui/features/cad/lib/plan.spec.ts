import { describe, expect, it } from 'vitest'
import type { CadChangeRow } from '@/lib/cad/wire'
import { alsoChangedOf, decisionOf, replacesFormula, type ChangeOnCard } from './change-decision'
import { boxOf, frameOf, type PlanShape, type Point } from './plan-shapes'

const box = (left: number, bottom: number, right: number, top: number): Point[] => [
  [left, bottom],
  [right, bottom],
  [right, top],
  [left, top],
]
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

describe('the plan of a story', () => {
  it('keeps every point inside the picture, with north at the top, for any size of building', () => {
    for (const size of [3, 400]) {
      const shape: PlanShape = { guid: null, type: 'Wall', points: box(0, 0, size, size / 2), closed: true, role: 'changed' }
      const frame = frameOf([shape])
      if (!frame) throw new Error('nothing to draw')
      const drawn = boxOf(shape.points.map(frame.at))
      expect(drawn.left).toBeGreaterThanOrEqual(0)
      expect(drawn.right).toBeLessThanOrEqual(frame.width)
      expect(frame.at([0, size / 2])[1]).toBeLessThan(frame.at([0, 0])[1])
    }
  })
})

describe('a change as the server sends it', () => {
  const view = (over: object) => ({ id: 'c', status: 'applied', changes: [row({})], outcome: null, outdatedZones: [], ...over }) as unknown as ChangeOnCard

  it('tells the openings of a changed wall from what changed unannounced', () => {
    const also = (type: string, action: CadChangeRow['action'] = 'modify') => row({ guid: `${type}-${action}`, type, action })
    const alsoChanged = [also('Window'), also('Door', 'delete'), also('Label'), also('Slab')]
    const { followed, unexpected } = alsoChangedOf(view({ changes: [row({ type: 'Wall' })], outcome: { alsoChanged } }))
    expect([followed, unexpected].map((rows) => rows.map(({ type }) => type))).toEqual([['Window', 'Label'], ['Door', 'Slab']])
  })

  it('knows which elements were not confirmed, once each, and says nothing when one is unnamed', () => {
    const missed = [{ guid: 'a' }, { guid: 'a' }, { guid: 'b' }]
    expect(decisionOf(view({ outcome: { missed } })).unconfirmed).toEqual(['a', 'b'])
    expect(decisionOf(view({ outcome: { missed: [{ guid: null }] } })).unconfirmed).toBeNull()
  })

  it('tells a formula that is overwritten from one that comes back', () => {
    const calculated = { ...row({}), beforeStatus: 'calculated' as const }
    expect(replacesFormula({ ...calculated, afterStatus: 'own' })).toBe(true)
    expect(replacesFormula({ ...calculated, afterStatus: 'default' })).toBe(false)
  })
})
