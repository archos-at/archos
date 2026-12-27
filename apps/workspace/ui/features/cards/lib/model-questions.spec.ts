import { expect, it } from 'vitest'
import { MANY_SELECTED, questionsFor } from './model-questions'

const selected = (count: number, types?: Record<string, number>) => ({ count, guids: [], types })

it('asks about the kind of element that is selected, else about the selection, else about the model', () => {
  expect(questionsFor(selected(3, { Wall: 3 }))[0]).toBe('wall')
  expect(questionsFor(selected(3, { Wall: 2, Door: 1 }))[0]).toBe('selection')
  expect(questionsFor(selected(3, { Morph: 3 }))[0]).toBe('selection')
  expect(questionsFor(selected(120))[0]).toBe('selection')
  expect(questionsFor(selected(0, {}))).toEqual(['show', 'check', 'change', 'lists', 'stamps'])
  expect(questionsFor(null)).toEqual(['show', 'check', 'change', 'lists', 'stamps'])
})

it('offers no question about every element of a very large selection', () => {
  const questions = questionsFor(selected(MANY_SELECTED + 1))
  expect(questions).not.toContain('selection')
  expect(questions[0]).toBe('summary')
})

it('offers the lists and the stamps whatever is selected', () => {
  for (const selection of [null, selected(3, { Wall: 3 }), selected(MANY_SELECTED + 1)]) {
    expect(questionsFor(selection).slice(3)).toEqual(['lists', 'stamps'])
  }
})
