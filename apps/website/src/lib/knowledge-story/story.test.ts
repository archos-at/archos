import { describe, expect, test } from 'bun:test'
import copy from '../../i18n/pages/home'
import { GROUND_FLOOR, house } from './house'
import { onPlan, sheets } from './sheets'
import { corners, distance, placed, type Vec } from './space'
import { BEATS, BEFORE, houseView, LAST, LENGTH, links, RESTS, scrolledAt, sheetPose, thread, timeAt, type Shape } from './story'

const shapes: Shape[] = [{ tall: false }, { tall: true }]
const STEP = 0.002
const moments = Array.from({ length: Math.round((LAST + 1 - BEFORE) / STEP) }, (_, i) => BEFORE + i * STEP)

describe('the story of the office’s knowledge', () => {
  test('has a sentence for every beat and a word for every drawing, in both languages', () => {
    for (const { knowledge } of Object.values(copy)) {
      expect(knowledge.story.beats).toHaveLength(BEATS.length)
      expect(knowledge.story.documents).toHaveLength(sheets.length)
      expect(knowledge.story.places).toHaveLength(sheets.length)
      expect(knowledge.story.roles).toHaveLength(links(4.8, shapes[0]).length)
    }
  })

  test('only moves forward while the reader scrolls down, and ends with the track', () => {
    const times = Array.from({ length: 400 }, (_, i) => timeAt(-1 + (i / 399) * (LENGTH + 1)))
    for (const [i, time] of times.entries()) if (i > 0) expect(time).toBeGreaterThanOrEqual(times[i - 1])
    expect(timeAt(0)).toBe(0)
    expect(timeAt(LENGTH)).toBeCloseTo(LAST)
  })

  test('finds its way back to the same moment when the screen turns', () => {
    for (const time of moments.filter((at) => at < LAST)) expect(timeAt(scrolledAt(time))).toBeCloseTo(time, 6)
  })

  test('rests inside each beat for readers who asked for less motion', () => {
    expect(RESTS.map(Math.floor)).toEqual(BEATS.map((_, i) => i))
  })

  test('never lets a document jump between two scroll positions', () => {
    for (const shape of shapes) {
      for (const [sheet, size] of sheets.entries()) {
        let before = corners(size).map((corner) => placed(sheetPose(sheet, moments[0], shape), corner))
        for (const time of moments.slice(1)) {
          const now = corners(size).map((corner) => placed(sheetPose(sheet, time, shape), corner))
          const moved = Math.max(...now.map((corner, i) => distance(corner, before[i])))
          if (moved > 0.25) throw new Error(`document ${sheet} jumps by ${moved.toFixed(2)} at ${time.toFixed(3)}, tall: ${shape.tall}`)
          before = now
        }
      }
    }
  })

  test('keeps the thread in one piece from the search to the finding', () => {
    for (const shape of shapes) {
      for (const time of moments.filter((at) => at > 2.9 && at < 6.1)) {
        const [a, b] = [thread(time, shape), thread(time + STEP, shape)]
        if (!a || !b) {
          const left = a ?? b
          expect(left ? left.tone * left.shown : 0).toBeLessThan(0.05)
          continue
        }
        const moved = Math.max(...a.points.map((point, i) => distance(point, b.points[i])))
        if (moved > 0.35) throw new Error(`the thread jumps by ${moved.toFixed(2)} at ${time.toFixed(3)}, tall: ${shape.tall}`)
      }
    }
  })

  test('raises the house on the very plan that was checked', () => {
    const front: Vec = [...onPlan(GROUND_FLOOR.x[0], GROUND_FLOOR.z[1]), 0]
    expect(sheets[0].strokes.some(({ points }) => points.some((point) => distance(point, front) < 0.001))).toBe(true)
    const walls = house.flatMap((part) => part.strokes)
    for (const shape of shapes) {
      const [plan, view] = [sheetPose(0, 6.9, shape), houseView(6.9, shape)]
      const corner = placed(plan, front)
      const nearest = Math.min(...walls.flatMap((wall) => wall.points.map((point) => distance(placed(view, point), corner))))
      expect(nearest).toBeLessThan(0.001)
    }
  })

  test('draws only finite lines', () => {
    const strokes = [...sheets.flatMap((sheet) => sheet.strokes), ...house.flatMap((part) => part.strokes)]
    expect(strokes.every(({ points }) => points.flat().every(Number.isFinite))).toBe(true)
  })
})
