import { describe, expect, it } from 'vitest'
import { joinCorners, type PlanShape, type Point } from './plan-shapes'
import { allStoriesOf, blockOf, blocksOf, type Camera, cameraAt, hiddenOnes, project, stageOf } from './space'

const box = (left: number, bottom: number, right: number, top: number): Point[] => [
  [left, bottom],
  [right, bottom],
  [right, top],
  [left, top],
]
const wall = (points: Point[], over: Partial<PlanShape> = {}): PlanShape => ({ guid: 'w', type: 'Wall', points, closed: true, role: 'context', base: 0, height: 3, ...over })
const HOUSE: PlanShape[] = [wall(box(0, 0, 10, 0.4)), wall(box(9.6, 0, 10, 8)), wall(box(0, 7.6, 10, 8)), wall(box(0, 0, 0.4, 8))]
const volume = ({ footprint, base, top }: ReturnType<typeof blockOf>): number => {
  const xs = footprint.map(([x]) => x)
  const ys = footprint.map(([, y]) => y)
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) * (top - base)
}

describe('a story in space', () => {
  it('leaves the openings of a wall free, and loses nothing else', () => {
    const window = wall(box(4, 0, 5, 0.4), { type: 'Window', base: 1, height: 1.5 })
    const door = wall(box(7, 0, 8, 0.4), { type: 'Door', base: 0, height: 2 })
    const total = blocksOf(HOUSE[0], [window, door]).map(volume).reduce((all, one) => all + one, 0)
    expect(total).toBeCloseTo(10 * 0.4 * 3 - 0.4 * 1.5 - 0.4 * 2)
    expect(blocksOf(HOUSE[2], [window, door])).toHaveLength(1)
  })

  it('leaves a wall whole beside an opening of the story above it', () => {
    const above = wall(box(4, 0, 5, 0.4), { type: 'Window', base: 4, height: 1.5 })
    expect(blocksOf(HOUSE[0], [above])).toHaveLength(1)
  })

  it('stands every story at its height under the highest one', () => {
    const story = (elevation: number | undefined, guid: string) => ({ story: 1, storyName: null, elevation, height: 3, shapes: [wall(box(0, 0, 10, 0.4), { guid, role: 'changed' as const }), wall(box(0, 7, 10, 8))] })
    const isTold = ({ role }: PlanShape) => role !== 'context'
    const together = allStoriesOf([story(6, 'top'), story(0, 'ground'), story(3, 'first')], isTold)
    expect(together?.shapes.map(({ guid, base }) => [guid, base])).toEqual([['ground', -6], ['first', -3], ['top', 0]])
    expect(allStoriesOf([story(6, 'top'), story(undefined, 'older connector')], isTold)).toBeNull()
  })

  it('joins the corner of two walls of one story, and never with a wall of another', () => {
    const [front, side] = [wall(box(0, 0, 10, 0.4)), wall(box(10, 0.4, 10.4, 8))]
    const reach = (other: PlanShape) => Math.max(...joinCorners([front, other])[0].points.map(([x]) => x))
    expect(reach(side)).toBeCloseTo(10.4)
    expect(reach({ ...side, base: 3 })).toBe(10)
  })

  it('finds the pale wall that most of a painted one covers', () => {
    const block = (y: number) => ({ footprint: box(0, y, 10, y + 0.4), base: 0, top: 3 })
    const camera: Camera = { yaw: 0, pitch: 0.3, scale: 1, centre: [5, 0.5, 0], middle: [0, 0] }
    const [near, far] = [block(0), block(1)]
    const covered = hiddenOnes([{ block: far, pale: true }, { block: near, pale: false }], camera)
    expect(covered.map((one) => one.block)).toEqual([far])
    expect(hiddenOnes([{ block: far, pale: false }, { block: near, pale: true }], camera)).toEqual([])
  })

  it('keeps the whole story and the storeys below on the page, however it is turned', () => {
    const stage = stageOf({ story: 1, storyName: '1. OG', shapes: HOUSE, height: 3, below: [{ base: -3, height: 3, outlines: [box(0, 0, 10, 8)] }] })
    for (const yaw of [0, 2, 4]) {
      const { camera } = cameraAt(stage, yaw, 1, 280)
      for (const [x, y] of stage.corners.map(project(camera))) {
        expect(x).toBeGreaterThan(9)
        expect(x).toBeLessThan(331)
        expect(y).toBeGreaterThan(9)
        expect(y).toBeLessThan(271)
      }
    }
  })
})
