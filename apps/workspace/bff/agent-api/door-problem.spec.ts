/**
 * @vitest-environment node
 *
 * Every refusal on the door as an RFC 9457 problem (ADR-0170), whichever shape
 * the route answered: the app's `{ error, code, details }` envelope, a problem
 * the route already wrote, or a bare status.
 */
import { describe, expect, it } from 'vitest'
import { backendRefusal } from './backend-operations'
import { refusalResult, validationRefusalText } from './door-problem'

describe('refusalResult', () => {
  it('gives the model the route’s words and a client the problem', () => {
    const result = refusalResult({ status: 403, ok: false, body: { error: 'Runs only on the person’s own yes.', code: 'PERSON_DECISION_REQUIRED' } })
    expect(result.isError).toBe(true)
    expect(result.content).toEqual([{ type: 'text', text: 'Runs only on the person’s own yes. (HTTP 403, PERSON_DECISION_REQUIRED)' }])
    expect(result.structuredContent).toMatchObject({ problem: { status: 403, code: 'PERSON_DECISION_REQUIRED' } })
  })
})

describe('a validation error from the backend', () => {
  const missing = { detail: [{ type: 'missing', loc: ['body', 'modelId'], msg: 'Field required', input: {} }] }
  const wrongType = { detail: [{ type: 'int_parsing', loc: ['query', 'limit'], msg: 'Input should be a valid integer', input: 'x' }] }

  it('names the field and what to send, not the raw issue list', () => {
    const result = refusalResult({ status: 422, ok: false, body: missing })
    expect(result.content).toEqual([{ type: 'text', text: 'The input was refused. `modelId`: send it. (HTTP 422)' }])
    expect(JSON.stringify(result)).not.toContain('Field required')
  })

  it('names every field, and says which values a literal allows', () => {
    const text = validationRefusalText([
      ...wrongType.detail,
      { type: 'literal_error', loc: ['body', 'how'], msg: 'Input should be', ctx: { expected: "'text' or 'visual'" } },
    ])
    expect(text).toBe("The input was refused. `limit`: send a whole number. `how`: send one of 'text' or 'visual'.")
  })

  it('leaves anything that is not a validation list alone', () => {
    expect(validationRefusalText('nope')).toBeNull()
    expect(validationRefusalText([{ foo: 1 }])).toBeNull()
  })

  it('answers the same words for a backend operation', () => {
    expect(backendRefusal(422, missing).body).toMatchObject({ code: 'invalid_input', error: expect.stringContaining('`modelId`: send it.') })
  })
})
