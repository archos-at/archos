import type { PlanShape, Point, StoryPlan } from './plan-shapes'

const FLOOR = 3
const OUTLINE: readonly Point[] = [[0, 0], [12, 0], [12, 5], [7, 5], [7, 10], [0, 10]]

const box = (left: number, bottom: number, right: number, top: number): Point[] => [
  [left, bottom],
  [right, bottom],
  [right, top],
  [left, top],
]

const wall = (guid: string, role: PlanShape['role'], points: Point[]): PlanShape => ({
  guid,
  type: 'Wall',
  points,
  closed: true,
  role,
  base: 0,
  height: 2.7,
})
const glass = (guid: string, points: Point[]): PlanShape => ({
  guid,
  type: 'Window',
  points,
  closed: true,
  role: 'context',
  base: 0.9,
  height: 1.4,
})

/** An invented house with six outer walls, for the picture of what the program can do. */
export const SAMPLE_STORY: StoryPlan = {
  story: 2,
  storyName: null,
  height: FLOOR,
  below: [
    { base: -FLOOR, height: FLOOR, outlines: [OUTLINE] },
    { base: -2 * FLOOR, height: FLOOR, outlines: [OUTLINE] },
  ],
  shapes: [
    { guid: 'floor', type: 'Slab', points: OUTLINE, closed: true, role: 'context', base: -0.25, height: 0.25 },
    wall('outer-1', 'changed', box(0, 0, 12, 0.4)),
    wall('outer-2', 'changed', box(11.6, 0.4, 12, 5)),
    wall('outer-3', 'changed', box(7, 4.6, 11.6, 5)),
    wall('outer-4', 'changed', box(6.6, 5, 7, 10)),
    wall('outer-5', 'changed', box(0, 9.6, 6.6, 10)),
    wall('outer-6', 'changed', box(0, 0.4, 0.4, 9.6)),
    wall('inner-1', 'context', box(0.4, 4.9, 6.6, 5.05)),
    wall('inner-2', 'context', box(6.7, 0.4, 6.85, 4.6)),
    wall('inner-3', 'context', box(3.4, 5.05, 3.55, 9.6)),
    glass('glass-1', box(1.6, 0, 3.4, 0.4)),
    glass('glass-2', box(4.6, 0, 6, 0.4)),
    glass('glass-3', box(8.4, 0, 10.4, 0.4)),
    glass('glass-4', box(11.6, 1.6, 12, 3.6)),
    glass('glass-5', box(6.6, 6.4, 7, 8.4)),
  ],
}
