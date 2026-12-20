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
    expect(result.content).toEqual([{ type: 'text', text: 'Not allowed: Runs only on the person’s own yes.' }])
    expect(result.structuredContent).toMatchObject({ problem: { status: 403, code: 'PERSON_DECISION_REQUIRED' } })
  })
})

describe('a 404 names not found or no access once', () => {
  it('does not repeat the prefix and refuses existence and access together', () => {
    const result = refusalResult({ status: 404, ok: false, body: { error: 'Not found' } }, '"id": The project id (a UUID), from project-list')
    expect(result.content).toEqual([
      { type: 'text', text: 'Not found or no access. "id": The project id (a UUID), from project-list' },
    ])
  })

  it('keeps a specific 404 message after one refusal prefix', () => {
    const result = refusalResult({ status: 404, ok: false, body: { error: 'Ask not found' } })
    expect(result.content).toEqual([{ type: 'text', text: 'Not found: Ask not found' }])
  })
})

describe('a validation error from the backend', () => {
  const missing = { detail: [{ type: 'missing', loc: ['body', 'modelId'], msg: 'Field required', input: {} }] }
  const wrongType = { detail: [{ type: 'int_parsing', loc: ['query', 'limit'], msg: 'Input should be a valid integer', input: 'x' }] }

  it('names the field and what to send, not the raw issue list', () => {
    const result = refusalResult({ status: 422, ok: false, body: missing })
    expect(result.content).toEqual([{ type: 'text', text: 'Not run: The input was refused. `modelId`: send it.' }])
    expect(JSON.stringify(result)).not.toContain('Field required')
  })

  it('names every field, and says which values a literal allows', () => {
    const text = validationRefusalText([
      ...wrongType.detail,
      { type: 'literal_error', loc: ['body', 'how'], msg: 'Input should be', ctx: { expected: "'text' or 'visual'" } },
    ])
    expect(text).toBe("The input was refused. `limit`: send a whole number. `how`: send one of 'text' or 'visual'.")
  })

  it('names a malformed UUID field and asks for a UUID', () => {
    const text = validationRefusalText([
      { type: 'invalid_format', loc: ['params', 'id'], msg: 'Invalid UUID', ctx: { format: 'uuid' } },
    ])
    expect(text).toBe('The input was refused. `id`: send a UUID.')
  })

  it('leaves anything that is not a validation list alone', () => {
    expect(validationRefusalText('nope')).toBeNull()
    expect(validationRefusalText([{ foo: 1 }])).toBeNull()
  })

  it('answers the same words for a backend operation', () => {
    expect(backendRefusal(422, missing).body).toMatchObject({ code: 'invalid_input', error: expect.stringContaining('`modelId`: send it.') })
  })
})
