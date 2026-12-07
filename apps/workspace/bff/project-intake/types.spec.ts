/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { closingIntentSchema } from './types'

describe('project intake contract', () => {
  it('takes a closing intent in the create form’s months', () => {
    expect(closingIntentSchema.parse({ outcome: 'completed', endedOn: '2024-06' })).toEqual({
      outcome: 'completed',
      endedOn: '2024-06',
    })
    expect(closingIntentSchema.safeParse({ outcome: 'cancelled', startedOn: null, endedOn: '2024-06' }).success).toBe(true)
    expect(closingIntentSchema.safeParse({ outcome: 'completed', endedOn: '2024-13' }).success).toBe(false)
    expect(closingIntentSchema.safeParse({ outcome: 'completed', endedOn: '2024-06-01' }).success).toBe(false)
    expect(closingIntentSchema.safeParse({ outcome: 'abandoned', endedOn: '2024-06' }).success).toBe(false)
  })
})
