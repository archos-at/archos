import { expect, it } from 'vitest'
import { COPY_CONDITIONS, sendsNewStates, type CopyConditions } from './copy-rule'

const every = (value: boolean): CopyConditions => ({ saidYesInProgram: value, officeOn: value, modelOn: value })

it('sends a model’s new state to its project only when every condition holds, and no single one is enough', () => {
  expect(sendsNewStates(every(true))).toBe(true)
  for (const condition of COPY_CONDITIONS) {
    expect(sendsNewStates({ ...every(true), [condition]: false })).toBe(false)
    expect(sendsNewStates({ ...every(false), [condition]: true })).toBe(false)
  }
})
