import { describe, expect, it } from 'vitest'
import { pictureOf } from './picture'

const shape = { guid: 'g', type: 'Wall', points: [[0, 0], [1, 0]], closed: false, role: 'changed' }
const plan = (story: number) => ({ story, storyName: null, shapes: [shape] })

describe('the picture of a change', () => {
  it('holds a plan for every story, and one that cannot be read costs only itself', () => {
    const empty = { story: 3, storyName: 'DG', shapes: [] }
    const picture = pictureOf({ plan: plan(0), furtherPlans: [plan(1), { story: 2, shapes: 'none' }, empty] })
    expect(picture?.plan?.story).toBe(0)
    expect(picture?.furtherPlans?.map(({ story }) => story)).toEqual([1, 3])
  })

  it('is as before where a connector knows one plan only', () => {
    expect(pictureOf({ plan: plan(0) })).toMatchObject({ plan: { story: 0 }, furtherPlans: undefined })
  })
})
