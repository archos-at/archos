import { describe, expect, it } from 'vitest'
import { drawRequestSchema, MAX_DRAWING_BYTES, saveDrawingRequestSchema } from './wire'

const VERSION = '22222222-2222-4222-8222-222222222222'
const element = { id: 'a', type: 'freedraw', x: 1, y: 2 }
const scene = (elements: unknown[], more = {}) => saveDrawingRequestSchema.safeParse({ versionId: VERSION, page: 1, elements, replaces: [], ...more })

describe('a scene somebody saves', () => {
  it('drops links and foreign data an element carries', () => {
    const read = scene([{ ...element, link: 'javascript:alert(1)', customData: { a: 1 }, strokeColor: '#e03131' }])
    expect(read.data?.elements[0]).toEqual({ ...element, link: null, customData: undefined, strokeColor: '#e03131' })
  })

  it.each([
    ['an embedded page', [{ ...element, type: 'embeddable' }]],
    ['a picture', [{ ...element, type: 'image' }]],
    ['a place that is no number', [{ ...element, x: Number.NaN }]],
    ['more than fits', [{ ...element, text: 'x'.repeat(MAX_DRAWING_BYTES) }]],
  ])('refuses %s', (_, elements) => {
    expect(scene(elements).success).toBe(false)
  })

  it('takes an empty scene, which removes the drawing', () => {
    expect(scene([]).success).toBe(true)
  })

  it('refuses a field it does not know', () => {
    expect(scene([element], { colour: 'red' }).success).toBe(false)
  })
})

it('takes a skeleton without a version, for the current one, and refuses an empty one', () => {
  expect(drawRequestSchema.safeParse({ page: 1, elements: [{ type: 'rectangle' }] }).success).toBe(true)
  expect(drawRequestSchema.safeParse({ page: 1, elements: [] }).success).toBe(false)
})
