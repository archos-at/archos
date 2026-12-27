import { describe, expect, test } from 'bun:test'
import copy from '../i18n/pages/architecture-ai'
import { EXPERTS_ASTRAY, hatching, MODEL_ASTRAY, QUESTIONS, strayingQuestions } from './answer-hatching'
import { MONTHS, TASKS } from './architect-tasks'
import { compare } from './house-differences'
import { DRAWN_STEPS, firstOrder } from './houses'
import { FIBRES, fibreAt, HEIGHT, labelBoxes, MONTH_WIDTH, NAME_COLUMN, opening, PHONE_LINE, PHONE_SCALE, ROWS, threads, WIDTH } from './task-threads'

const CLEAR_GAP = 6

const strokes = (d: string): number => d.split('M').length - 1

describe('the threads of the 24 tasks', () => {
  test('one thread per task, nine of them named, fourteen never opened', () => {
    const drawn = threads()
    expect(drawn).toHaveLength(24)
    expect(drawn.filter(({ current }) => current)).toHaveLength(9)
    expect(drawn.filter(({ fibres }) => fibres.length === 1)).toHaveLength(14)
  })

  test('a thread is open in the middle of exactly the months the data lists, and closed in all others', () => {
    for (const task of TASKS)
      MONTHS.forEach((month, i) => expect(opening(task, (i + 0.5) * MONTH_WIDTH)).toBe(task.measured.includes(month) ? 1 : 0))
  })

  test('a closed thread draws all its fibres on one line', () => {
    ROWS.forEach((task, row) =>
      MONTHS.forEach((month, i) => {
        const x = (i + 0.5) * MONTH_WIDTH
        if (!task.measured.includes(month)) expect(fibreAt(row, 0, x)).toBeCloseTo(fibreAt(row, FIBRES - 1, x), 6)
      }),
    )
  })

  test('the threads keep their order, a clear gap apart, and stay inside the drawing', () => {
    for (let x = 0; x <= WIDTH; x += MONTH_WIDTH / 8)
      ROWS.forEach((_, row) => {
        expect(fibreAt(row, 0, x)).toBeGreaterThan(0)
        expect(fibreAt(row, FIBRES - 1, x)).toBeLessThan(HEIGHT)
        if (row > 0) expect(fibreAt(row, 0, x) - fibreAt(row - 1, FIBRES - 1, x)).toBeGreaterThanOrEqual(CLEAR_GAP)
      })
  })

  for (const locale of ['de', 'en'] as const)
    test(`the nine names beside the drawing neither leave it nor overlap (${locale})`, () => {
      const boxes = labelBoxes(copy[locale].tasks.names, NAME_COLUMN)
      expect(boxes).toHaveLength(9)
      boxes.forEach((box, i) => {
        expect(box.top).toBeGreaterThanOrEqual(0)
        expect(box.bottom).toBeLessThanOrEqual(HEIGHT)
        if (i > 0) expect(box.top).toBeGreaterThanOrEqual(boxes[i - 1].bottom)
      })
    })

  test('the numbers that stand for the names on a phone have a caption line each', () => {
    const ends = threads().filter(({ current }) => current).map(({ end }) => end * PHONE_SCALE)
    ends.slice(1).forEach((end, i) => expect(end - ends[i]).toBeGreaterThanOrEqual(PHONE_LINE))
  })
})

describe('the two hatchings of the reading questions', () => {
  test('1,212 strokes each, 66 and 585 of them out of line', () => {
    for (const [straying, seed] of [[EXPERTS_ASTRAY, 17], [MODEL_ASTRAY, 52]]) {
      const field = hatching(straying, seed)
      expect(strokes(field.inLine) + strokes(field.outOfLine)).toBe(QUESTIONS)
      expect(strokes(field.outOfLine)).toBe(straying)
    }
    expect([EXPERTS_ASTRAY, MODEL_ASTRAY]).toEqual([66, 585])
  })

  test('where the strokes fall out of line is the same on every build', () => {
    expect([...strayingQuestions(66, 17)]).toEqual([...strayingQuestions(66, 17)])
    expect(hatching(585, 52)).toEqual(hatching(585, 52))
  })
})

test('the three plans show 23, 13 and 1 differing parts, as the copy says', () => {
  const counts = DRAWN_STEPS.map((step) => compare(firstOrder[step].map(({ elements }) => elements)).differences.length)
  for (const { office } of [copy.de, copy.en]) expect(office.steps.map(({ value }) => Number(value))).toEqual(counts)
  expect(counts).toEqual([23, 13, 1])
})
