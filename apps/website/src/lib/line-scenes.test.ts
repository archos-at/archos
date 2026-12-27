import { describe, expect, test } from 'bun:test'
import copy from '../i18n/pages/firms'
import { LINES, POINTS, scenes, SOURCE } from './line-scenes'

describe('the drawings of the morning', () => {
  test('there is one for every moment, and a calm one to end on', () => {
    for (const { morning } of Object.values(copy)) expect(scenes).toHaveLength(morning.moments.length + 1)
  })

  test('share the same lines, so that one can turn into the next', () => {
    for (const { xy, marked, weight } of scenes) {
      expect(xy).toHaveLength(LINES * POINTS * 2)
      expect(marked).toHaveLength(LINES * POINTS)
      expect(weight).toHaveLength(LINES)
      expect(xy.every(Number.isFinite)).toBe(true)
    }
  })

  test('lead to a single source', () => {
    const heaviest = scenes.map(({ weight }) => weight.filter((width) => width === Math.max(...weight)).length)
    expect(heaviest).toContain(1)
    expect(SOURCE.line).toBeLessThan(LINES)
  })
})
