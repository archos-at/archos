import { describe, expect, it } from 'vitest'
import type { AnswerOnPlan } from '@/shared/cards/answer-places'
import { mark } from '../components/document-view/document-view-marks.fixtures'
import { sharesOf, tagsToLay } from './use-plan-tags'

const SIZE = { width: 1000, height: 800 }

const ANSWER: AnswerOnPlan = {
  messageId: 'msg-1', words: new Map(),
  rings: [],
  places: [
    { documentId: 'doc-1', letter: 'A', page: 1, box: [0.6, 0.5, 0, 0], point: [0.6, 0.5] },
    { documentId: 'doc-1', letter: 'B', page: 1, box: [0.2, 0.3, 0.1, 0.1], point: null },
    { documentId: 'doc-1', letter: 'C', page: 2, box: [0.5, 0.5, 0, 0], point: [0.5, 0.5] },
  ],
}

const PINS = [
  mark({ id: 'a1', number: 3, x: 0.5, y: 0.5 }),
  mark({ id: 'a2', number: 1, x: 0.505, y: 0.5 }),
  mark({ id: 'a3', number: 2, x: 0.1, y: 0.1, assigneeUserId: 'user_jakob' }),
  mark({ id: 'a4', number: 120, x: 0.9, y: 0.9 }),
]

const review = (over: Partial<Parameters<typeof tagsToLay>[0]> = {}): Parameters<typeof tagsToLay>[0] => ({
  annotations: PINS,
  documentId: 'doc-1',
  selectedId: null,
  hoveredId: null,
  focus: null,
  findingFilter: 'all',
  listed: [],
  older: false,
  ...over,
})

const ids = (tags: ReturnType<typeof tagsToLay>) => tags.map((tag) => tag.id)

describe('what the plan lays out on a page', () => {
  it('takes the answer’s letters of this page, at their point or their region’s corner, a finger wide on touch', () => {
    const tags = tagsToLay(review({ annotations: [] }), { page: 1, answer: ANSWER, size: SIZE, coarse: false })
    expect(tags).toEqual([
      { id: 'letter:A', kind: 'letter', point: { x: 0.6, y: 0.5 }, w: 24, h: 24 },
      { id: 'letter:B', kind: 'letter', point: { x: 0.2, y: 0.3 }, w: 24, h: 24 },
    ])
    const touch = tagsToLay(review({ annotations: [] }), { page: 1, answer: ANSWER, size: SIZE, coarse: true })
    expect(touch.map((tag) => tag.w)).toEqual([44, 44])
  })

  it('takes the pins as drawn, a stack as one under its lowest number, in the order of their numbers', () => {
    const tags = tagsToLay(review(), { page: 1, answer: null, size: SIZE, coarse: false })
    expect(tags.map(({ id, w, h }) => ({ id, w, h }))).toEqual([
      { id: 'a2', w: 30, h: 30 },
      { id: 'a3', w: 24, h: 24 },
      { id: 'a4', w: 30, h: 24 },
    ])
  })

  it('keeps the open pin out of any stack', () => {
    expect(ids(tagsToLay(review({ selectedId: 'a1' }), { page: 1, answer: null, size: SIZE, coarse: false }))).toEqual(['a2', 'a3', 'a1', 'a4'])
  })

  it('leaves out the pins the Details list folds to dots, but not the open one', () => {
    const tags = tagsToLay(review({ selectedId: 'a1', focus: 'person:user_jakob', listed: [PINS[2]!] }), {
      page: 1,
      answer: null,
      size: SIZE,
      coarse: false,
    })
    expect(ids(tags)).toEqual(['a3', 'a1'])
  })
})

describe('the boxes a page’s text layer holds', () => {
  const run = (text: string, rect: { left: number; top: number; width: number; height: number }): Element => {
    const span = document.createElement('span')
    span.textContent = text
    span.getBoundingClientRect = () => rect as DOMRect
    return span
  }

  it('are read once as shares of the page, so a zoom does not move them', () => {
    const frame = { left: 100, top: 50, width: 1000, height: 800 }
    const shares = sharesOf(
      [
        run('0.05 Bad', { left: 600, top: 450, width: 50, height: 10 }),
        run('  ', { left: 0, top: 0, width: 10, height: 10 }),
        run('2,30', { left: 300, top: 300, width: 0, height: 0 }),
      ],
      frame
    )
    expect(shares).toEqual([{ x: 0.5, y: 0.5, w: 0.05, h: 0.0125 }])
    expect(sharesOf([run('0.05 Bad', { left: 0, top: 0, width: 5, height: 5 })], { ...frame, width: 0 })).toEqual([])
  })
})
