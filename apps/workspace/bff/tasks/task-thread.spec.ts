/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { isTaskThread, taskThreadConversationId } from './task-thread'

const DEFINITION = '3f8b0d2e-0000-4000-8000-000000000001'

describe('isTaskThread', () => {
  it('recognises a standing thread from the row alone, with no query', () => {
    expect(isTaskThread({ id: taskThreadConversationId(DEFINITION), jobId: DEFINITION })).toBe(true)
  })

  it('does not mistake a per-fire job conversation for one', () => {
    expect(isTaskThread({ id: 's_0e1b2c3d_1111_4111_8111_111111111111', jobId: DEFINITION })).toBe(
      false,
    )
  })
})
