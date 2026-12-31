/**
 * @vitest-environment node
 */

import { expect, it } from 'vitest'
import { lateStartBlock } from './late-start'

const now = new Date('2026-12-08T09:00:00Z')

it('names both times to a run that starts well after its own', () => {
  const block = lateStartBlock(new Date('2026-12-07T06:00:00Z'), now)
  expect(block).toContain('2026-12-07T06:00:00.000Z')
  expect(block).toContain('2026-12-08T09:00:00.000Z')
})

it('says nothing within the quarter of an hour the scheduler may need, nor to a run a person started', () => {
  expect(lateStartBlock(new Date('2026-12-08T08:46:00Z'), now)).toBe('')
  expect(lateStartBlock(undefined, now)).toBe('')
})
