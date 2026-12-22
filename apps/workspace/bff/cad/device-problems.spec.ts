import { expect, it } from 'vitest'
import { readProblems, writeProblems } from './device-problems'

const INSTANCE = 'a1b2c3d4-0000-4000-8000-000000000001'

it('keeps the reason and the program a problem is about', () => {
  const problems = [{ reason: 'not_answering', message: 'A dialog is open.', instanceId: INSTANCE }]
  expect(readProblems(writeProblems(problems))).toEqual(problems)
  expect(writeProblems([])).toBeNull()
  expect(readProblems(null)).toEqual([])
})

it('reads the plain message an earlier release stored', () => {
  expect(readProblems('Archicad is not answering.')).toEqual([{ reason: 'unknown', message: 'Archicad is not answering.' }])
})
