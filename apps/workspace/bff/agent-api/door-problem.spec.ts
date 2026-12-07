/**
 * @vitest-environment node
 *
 * Every refusal on the door as an RFC 9457 problem (ADR-0170), whichever shape
 * the route answered: the app's `{ error, code, details }` envelope, a problem
 * the route already wrote, or a bare status.
 */
import { describe, expect, it } from 'vitest'
import { refusalResult } from './door-problem'

describe('refusalResult', () => {
  it('gives the model the route’s words and a client the problem', () => {
    const result = refusalResult({ status: 403, ok: false, body: { error: 'Runs only on the person’s own yes.', code: 'PERSON_DECISION_REQUIRED' } })
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: 'Runs only on the person’s own yes. (HTTP 403, PERSON_DECISION_REQUIRED)' }])
    expect(result.structuredContent).toMatchObject({ problem: { status: 403, code: 'PERSON_DECISION_REQUIRED' } })
  })
})
