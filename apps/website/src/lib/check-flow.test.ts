import { describe, expect, test } from 'bun:test'
import copy from '../i18n/pages/building-model'
import { GATES, HEIGHT, strands, WIDTH } from './check-flow'

const flow = strands()
const arriving = flow.filter((strand) => strand.stoppedAt === null)
const last = (strand: (typeof flow)[number]) => strand.points[strand.points.length - 1]

describe('the drawing of changes passing the checks', () => {
  test('has a gate for every stage the page names', () => {
    for (const { flow: words, stages } of Object.values(copy)) {
      expect(words.gates).toHaveLength(GATES.length)
      expect(stages.items).toHaveLength(GATES.length)
    }
  })

  test('keeps every line inside the picture', () => {
    for (const { points } of flow) {
      expect(points.every(([, y]) => y > 0 && y < HEIGHT)).toBe(true)
    }
  })

  test('ends a wrong change at the gate that stops it', () => {
    for (const strand of flow) {
      expect(last(strand)[0]).toBe(strand.stoppedAt === null ? WIDTH : GATES[strand.stoppedAt])
    }
  })

  test('never lets a hint stop a change', () => {
    expect(flow.some((strand) => strand.hintAt)).toBe(true)
    expect(flow.filter((strand) => strand.hintAt).every((strand) => strand.stoppedAt === null)).toBe(true)
    expect(flow.some((strand) => strand.stoppedAt === 3)).toBe(false)
  })

  test('brings what is left into even order', () => {
    const heights = arriving.map((strand) => last(strand)[1])
    const gaps = heights.slice(1).map((y, i) => y - heights[i])
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.3)
  })
})
