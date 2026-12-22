import { describe, expect, it } from 'vitest'
import type { PlanShape, Point, StoryPlan } from './plan-shapes'
import { frameOf } from './plan-shapes'
import {
  backToFront,
  bestYaw,
  blockOf,
  blocksOf,
  cameraAt,
  cameraBetween,
  carries,
  facesOf,
  outlineIn,
  planCamera,
  project,
  stageOf,
} from './space'

const box = (left: number, bottom: number, right: number, top: number): Point[] => [
  [left, bottom],
  [right, bottom],
  [right, top],
  [left, top],
]
const wall = (points: Point[], over: Partial<PlanShape> = {}): PlanShape => ({
  guid: 'w', type: 'Wall', points, closed: true, role: 'context', base: 0, height: 3, ...over,
})
const HOUSE: PlanShape[] = [
  wall(box(0, 0, 10, 0.4), { guid: 'south' }),
  wall(box(9.6, 0, 10, 8), { guid: 'east' }),
  wall(box(0, 7.6, 10, 8), { guid: 'north' }),
  wall(box(0, 0, 0.4, 8), { guid: 'west' }),
]
const planOf = (shapes: PlanShape[], over: Partial<StoryPlan> = {}): StoryPlan => ({
  story: 1, storyName: '1. OG', shapes, height: 3, ...over,
})
const volume = ({ footprint, base, top }: ReturnType<typeof blockOf>): number => {
  const xs = footprint.map(([x]) => x)
  const ys = footprint.map(([, y]) => y)
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) * (top - base)
}
const sum = (values: number[]): number => values.reduce((all, one) => all + one, 0)

describe('a wall in space', () => {
  const window = wall(box(4, 0, 5, 0.4), { type: 'Window', base: 1, height: 1.5 })
  const door = wall(box(7, 0, 8, 0.4), { type: 'Door', base: 0, height: 2 })

  it('leaves its openings free, with sill and lintel, and loses nothing else', () => {
    const blocks = blocksOf(HOUSE[0], [window, door])
    expect(sum(blocks.map(volume))).toBeCloseTo(10 * 0.4 * 3 - 0.4 * 1.5 - 0.4 * 2)
    expect(blocks).toHaveLength(6)
  })

  it('is not cut by an opening of another wall', () => {
    expect(blocksOf(HOUSE[2], [window, door])).toHaveLength(1)
    expect(blocksOf(HOUSE[3], [window, door])).toHaveLength(1)
  })

  it('keeps its bend, one piece per stretch', () => {
    const bent: Point[] = [[0, 0], [2, 0.5], [4, 0], [4, 0.4], [2, 0.9], [0, 0.4]]
    expect(blocksOf(wall(bent), [])).toHaveLength(2)
  })

  it('stands as a thin sheet when only its line is known', () => {
    expect(volume(blockOf(wall([[0, 0], [4, 0]], { closed: false })))).toBeGreaterThan(0)
  })
})

describe('the view', () => {
  const plan = planOf(HOUSE, { below: [{ base: -3, height: 3, outlines: [box(0, 0, 10, 8)] }] })
  const stage = stageOf(plan)

  it('keeps the whole story and the storeys below on the page, however it is turned', () => {
    for (const yaw of [0, 0.6, 2, 4]) {
      const { camera } = cameraAt(stage, yaw, 1, 280)
      for (const [x, y] of stage.corners.map(project(camera))) {
        expect(x).toBeGreaterThan(9)
        expect(x).toBeLessThan(331)
        expect(y).toBeGreaterThan(9)
        expect(y).toBeLessThan(271)
      }
    }
  })

  it('begins exactly as the plan, so that the walls grow out of it', () => {
    const frame = frameOf(HOUSE)
    if (!frame) throw new Error('no frame')
    const { camera } = cameraAt(stage, 0.5)
    const at = project(cameraBetween(planCamera(stage, frame, 0.5), camera, 0))
    const [x, y] = frame.at([10, 8])
    expect(at([10, 8, 0])[0]).toBeCloseTo(x)
    expect(at([10, 8, 3])[1]).toBeCloseTo(y)
  })

  it('looks at the side that changes', () => {
    const facing = (guid: string): number =>
      bestYaw(planOf(HOUSE.map((one) => ({ ...one, role: one.guid === guid ? 'changed' : 'context' }))), stage)
    expect(Math.cos(facing('south'))).toBeGreaterThan(0)
    expect(Math.cos(facing('north'))).toBeLessThan(0)
    expect(Math.sin(facing('east'))).toBeGreaterThan(0)
    expect(Math.sin(facing('west'))).toBeLessThan(0)
  })

  it('paints the far wall before the near one from every side', () => {
    const items = HOUSE.map((shape) => ({ name: shape.guid, block: blockOf(shape) }))
    const order = (yaw: number) => backToFront(items, cameraAt(stage, yaw).camera).map(({ name }) => name)
    const [front, back] = [order(0.5), order(0.5 + Math.PI)]
    expect(front.indexOf('north')).toBeLessThan(front.indexOf('south'))
    expect(front.indexOf('west')).toBeLessThan(front.indexOf('east'))
    expect(back.indexOf('south')).toBeLessThan(back.indexOf('north'))
  })

  it('shows two sides and the top of a block', () => {
    const { camera } = cameraAt(stage, 0.5)
    expect(facesOf(blockOf(HOUSE[0]), camera).filter(({ towards }) => towards)).toHaveLength(3)
    expect(outlineIn(HOUSE[0], camera)).toHaveLength(6)
  })

  it('takes in an element far from the walls when it changes, and no street that only passes', () => {
    const lone = wall(box(30, 0, 31, 1), { role: 'demolished', height: undefined })
    expect(Math.max(...stageOf(planOf([...HOUSE, lone])).corners.map(([x]) => x))).toBe(31)
    expect(carries(wall(box(-40, -4, 60, 2), { type: 'Slab' }), stage)).toBe(false)
    expect(carries(wall(box(0, 0, 10, 8), { type: 'Slab' }), stage)).toBe(true)
  })
})
