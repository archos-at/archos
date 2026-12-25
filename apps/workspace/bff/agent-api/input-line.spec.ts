import { describe, expect, it } from 'vitest'
import { choiceLine, inputLine } from './input-line'

describe('the input of an operation on one line', () => {
  it('names the value to send, what is needed and, in brackets, what may be added', () => {
    const schema = { type: 'object', properties: { of: { const: 'project-members' }, projectId: {}, cursor: {}, limit: {}, idempotencyKey: {} }, required: ['of', 'projectId'] }
    expect(inputLine(schema)).toBe('of: project-members, projectId [cursor, limit]')
  })

  it('says a value that is the default too, so the line can be sent as it stands', () => {
    expect(inputLine({ type: 'object', properties: { view: { const: 'list' } } })).toBe('view: list')
  })

  it('leaves a switch that can only be turned on among the optional fields', () => {
    expect(inputLine({ type: 'object', properties: { view: { const: 'documents' }, includeArchived: { const: true } } })).toBe('view: documents [includeArchived]')
  })

  it('lists the values to choose from, and says when there are more', () => {
    expect(choiceLine('view', ['list', 'one'])).toBe('view: list | one')
    expect(choiceLine('view', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])).toBe('view: a | b | c | d | e | f | g | h | …')
  })

  it('cuts a long list of optional fields and shows that it did', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    expect(inputLine({ type: 'object', properties: Object.fromEntries(names.map((name) => [name, {}])) })).toBe('[a, b, c, d, e, f …]')
  })

  it('says when there is nothing to send', () => expect(inputLine({ type: 'object' })).toBe('no input'))
})
