import { describe, expect, it } from 'vitest'
import { misfitOf } from './tool-input'

const share = {
  name: 'share',
  inputSchema: {
    type: 'object',
    properties: { file: { type: 'string' }, days: { type: 'integer' }, note: { type: ['string', 'null'] }, anything: {} },
    required: ['file'],
    additionalProperties: false,
  },
}

describe('a call before anybody is asked about it', () => {
  it('passes when names and kinds fit', () => {
    expect(misfitOf(share, { file: 'a', days: 3, note: null, anything: [1] })).toBeNull()
  })

  it('names what is missing, unknown or of the wrong kind', () => {
    expect(misfitOf(share, {})).toContain('missing: file')
    expect(misfitOf(share, { file: 'a', colour: 'red' })).toContain('unknown: colour')
    expect(misfitOf(share, { file: 7, days: 1.5 })).toContain('wrong kind of value: file, days')
  })

  it('refuses a name it does not know only where the schema takes no others', () => {
    const open = { properties: { file: { type: 'string' } } }
    const given = { file: 'a', colour: 'red' }
    expect(misfitOf({ name: 'open', inputSchema: open }, given)).toBeNull()
    expect(misfitOf({ name: 'typed', inputSchema: { ...open, additionalProperties: { type: 'string' } } }, given)).toBeNull()
    const composed = { ...open, additionalProperties: false, anyOf: [{ properties: { colour: { type: 'string' } } }] }
    expect(misfitOf({ name: 'composed', inputSchema: composed }, given)).toBeNull()
  })

  it('takes null where the schema calls a value nullable', () => {
    const inputSchema = { properties: { due: { type: 'string', nullable: true }, title: { type: 'string' } } }
    expect(misfitOf({ name: 'task', inputSchema }, { due: null })).toBeNull()
    expect(misfitOf({ name: 'task', inputSchema }, { title: null })).toContain('wrong kind of value: title')
  })

  it('leaves a schema it cannot read to the server', () => {
    expect(misfitOf({ name: 'free', inputSchema: { type: 'object' } }, { whatever: 1 })).toBeNull()
    expect(misfitOf({ name: 'odd', inputSchema: { properties: 'none', required: 'all' } }, { whatever: 1 })).toBeNull()
    expect(misfitOf({ name: 'open', inputSchema: { properties: { a: {} }, additionalProperties: true } }, { b: 1 })).toBeNull()
  })
})
