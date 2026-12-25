import { describe, expect, test } from 'bun:test'
import copy from '../../i18n/pages/visuals'
import { trace } from '../contours'
import { archive } from './archive'
import { drawingOf, projection, type Colours, type Pen } from './drawing'
import { CHANGES, CLEAR_HEIGHT, DEPTH, FLOORS, house, LENGTH } from './house'
import { POSES } from './poses'
import { POSTERS, posterSvg } from './posters'
import { backToFront, covers, shape, type Box, type Solid } from './solids'
import { LONGEST_WAY, wayField, wayOut } from './way-out'

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box => ({ x0, y0, z0, x1, y1, z1 })
const wall = (from: Box): Solid => ({ ...from, material: 'wall', level: 0 })

describe('drawing solids from the back to the front', () => {
  test('a box nearer to the viewer covers the one behind it, and the one above covers the one below', () => {
    const [far, near, above] = [box(0, 5, 0, 1, 6, 1), box(0, 0, 0, 1, 1, 1), box(0, 5, 1, 1, 6, 2)]
    expect(covers(near, far, 1, -1)).toBe(1)
    expect(covers(near, far, 1, 1)).toBe(-1)
    expect(covers(above, far, 1, -1)).toBe(1)
  })

  test('boxes no line of sight connects have no order', () => {
    expect(covers(box(0, 0, 0, 1, 1, 1), box(0, 5, 3, 1, 6, 4), 1, -1)).toBe(0)
  })

  test.each([[1, 1], [1, -1], [-1, 1], [-1, -1]])('the house and the archive come in an order that hides nothing wrongly, seen from %i, %i', (x, y) => {
    for (const { solids } of [house, archive]) {
      const place = new Map(backToFront(solids, x, y).map((index, i) => [index, i]))
      const wrong = solids.flatMap((a, i) => solids.slice(i + 1).filter((b, k) => {
        const side = covers(a, b, x, y)
        return side !== 0 && Math.sign(place.get(i)! - place.get(i + 1 + k)!) !== side
      }))
      expect(wrong).toHaveLength(0)
    }
  })
})

test('two walls in one line show no seam, and the corner between them stays', () => {
  const [left] = shape([wall(box(0, 0, 0, 2, 0.2, 2)), wall(box(2, 0, 0, 4, 0.2, 2))])
  const atSeam = left.edges.south.filter(([a, b]) => a[0] === 2 && b[0] === 2)
  const atEnd = left.edges.south.filter(([a, b]) => a[0] === 0 && b[0] === 0)
  expect(atSeam).toHaveLength(0)
  expect(atEnd).toHaveLength(1)
})

describe('the house', () => {
  test('stands inside its own outline, with nothing reaching through a floor', () => {
    for (const { x0, x1, y0, y1, z0, z1, material, level } of house.solids) {
      expect(x0).toBeGreaterThanOrEqual(0)
      expect(x1).toBeLessThanOrEqual(LENGTH + 0.001)
      expect(y0).toBeGreaterThanOrEqual(0)
      expect(y1).toBeLessThanOrEqual(DEPTH + 0.001)
      if (material === 'slab') continue
      expect(z0).toBeGreaterThanOrEqual(FLOORS[level] - 0.001)
      expect(z1).toBeLessThanOrEqual(FLOORS[level] + CLEAR_HEIGHT + 0.001)
    }
  })

  test('keeps its furniture out of its walls', () => {
    const inWall = house.solids.filter((piece) => piece.material === 'furniture' && house.solids.some((other) =>
      other.material === 'wall' && other.level === piece.level && other.only === piece.only
      && piece.x0 < other.x1 - 0.01 && piece.x1 > other.x0 + 0.01 && piece.y0 < other.y1 - 0.01 && piece.y1 > other.y0 + 0.01 && piece.z0 < other.z1 && piece.z1 > other.z0))
    expect(inWall).toEqual([])
  })

  test('has every change the copy names', () => {
    for (const { revision } of Object.values(copy)) expect(revision.changes).toHaveLength(CHANGES.length)
    for (const { id } of CHANGES) expect(house.solids.some((solid) => solid.id === id && solid.only === 'after')).toBe(true)
  })
})

describe('the way out', () => {
  test('from the far corner is as long as the sources card says, and too long', () => {
    const { metres } = wayOut([38.2, 0.8])
    expect(metres).toBeGreaterThan(LONGEST_WAY)
    const said = (locale: 'de' | 'en') => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(metres)
    expect(copy.de.sources.questions[1].answer).toContain(`${said('de')} m`)
    expect(copy.en.sources.questions[1].answer).toContain(`${said('en')} m`)
  })

  test('is short enough from everywhere once there is a second exit', () => {
    for (let x = 1; x < LENGTH; x += 3) for (let y = 1; y < DEPTH; y += 2) expect(wayOut([x, y], 2).metres).toBeLessThan(LONGEST_WAY)
  })

  test('ends outside and never walks through a wall', () => {
    const walls = house.solids.filter(({ material, level, z0, only }) => material === 'wall' && level === 0 && z0 < 1 && only !== 'after')
    for (const from of [[38.2, 0.8], [15, 5], [36, 11], [3, 2]] as const) {
      const { points } = wayOut(from)
      expect(points[points.length - 1]).toEqual([0, 8.05])
      points.slice(1).forEach(([bx, by], i) => {
        const [ax, ay] = points[i]
        for (let s = 0; s <= 1; s += 0.01) {
          const [x, y] = [ax + (bx - ax) * s, ay + (by - ay) * s]
          expect(walls.some((w) => x > w.x0 && x < w.x1 && y > w.y0 && y < w.y1)).toBe(false)
        }
      })
    }
  })

  test('has rings of equal distance up to the limit', () => {
    expect(trace(wayField(), 10).length).toBeGreaterThan(0)
    expect(trace(wayField(), LONGEST_WAY).length).toBeGreaterThan(0)
  })
})

test('a plan is drawn square, one metre to the side being one metre in the picture', () => {
  const at = projection(POSES.plan)
  const [ax, ay] = at([0, 0, 3])
  const [bx, by] = at([10, 4, 8])
  expect(bx - ax).toBeCloseTo(10)
  expect(ay - by).toBeCloseTo(4)
})

test('the storey before a change shows none of its parts', () => {
  const drawn: string[] = []
  const pen: Pen = { fill: (_, colour) => void drawn.push(colour), lines: (_, colour) => void drawn.push(colour) }
  const colours = { mark: 'mark', markSoft: 'markSoft' } as Colours
  const marked = new Map(CHANGES.map(({ id }) => [id, 1]))
  const { draw } = drawingOf(house)
  draw(pen, { ...POSES.opened, revision: 0 }, colours, 20, { marked })
  expect(drawn.filter((colour) => colour?.startsWith('mark'))).toEqual([])
  draw(pen, POSES.opened, colours, 20, { marked })
  expect(drawn.filter((colour) => colour?.startsWith('mark')).length).toBeGreaterThan(0)
})

test.each(Object.keys(POSTERS) as (keyof typeof POSTERS)[])('the still picture "%s" is drawn', (name) => {
  expect(posterSvg(name, (token) => token)).toContain('<path')
})
