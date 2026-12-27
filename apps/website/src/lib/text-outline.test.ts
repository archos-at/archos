import { describe, expect, test } from 'bun:test'
import { widthOf, wrapped } from './text-outline'

describe('text set as outlines', () => {
  test('keeps every word and every line inside the width', () => {
    const text = 'Which edition applies in which state today'
    const lines = wrapped(text, 40, 300)
    expect(lines.join(' ')).toBe(text)
    expect(lines.every((line) => widthOf(line, 40) <= 300)).toBe(true)
  })

  test('keeps a deliberate line break', () => {
    expect(wrapped('One\ntwo three', 10, 1000)).toEqual(['One', 'two three'])
  })
})
