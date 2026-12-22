import { expect, it } from 'vitest'
import { MANY_SELECTED, questionsFor } from './model-questions'

const selected = (count: number, types?: Record<string, number>) => ({ count, guids: [], types })

it('asks about the kind of element that is selected, else about the selection, else about the model', () => {
  expect(questionsFor(selected(3, { Wall: 3 }))[0]).toBe('wall')
  expect(questionsFor(selected(3, { Wall: 2, Door: 1 }))[0]).toBe('selection')
  expect(questionsFor(selected(3, { Morph: 3 }))[0]).toBe('selection')
  expect(questionsFor(selected(120))[0]).toBe('selection')
  expect(questionsFor(selected(0, {}))).toEqual(['check', 'missing', 'overview'])
  expect(questionsFor(null)).toEqual(['check', 'missing', 'overview'])
})

it('offers no question about every element of a very large selection', () => {
  const questions = questionsFor(selected(MANY_SELECTED + 1))
  expect(questions).not.toContain('selection')
  expect(questions[0]).toBe('summary')
})
