import { describe, expect, it } from 'vitest'
import { misfitOf, schemaWithin } from './tool-input'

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

  it('leaves a kind that JSON does not know to the server', () => {
    for (const type of ['any', 'STRING', 'float', 'int', ['date', 'null']]) {
      expect(misfitOf({ name: 'odd', inputSchema: { properties: { value: { type } } } }, { value: 'x' })).toBeNull()
    }
  })

  it('misses nothing the server fills in itself', () => {
    const inputSchema = { properties: { limit: { type: 'integer', default: 10 }, note: { default: null }, query: { type: 'string' } }, required: ['limit', 'note', 'query'] }
    expect(misfitOf({ name: 'search', inputSchema }, { query: 'x' })).toBeNull()
    expect(misfitOf({ name: 'search', inputSchema }, {})).toContain('missing: query.')
  })

  it('leaves a schema it cannot read to the server', () => {
    expect(misfitOf({ name: 'free', inputSchema: { type: 'object' } }, { whatever: 1 })).toBeNull()
    expect(misfitOf({ name: 'odd', inputSchema: { properties: 'none', required: 'all' } }, { whatever: 1 })).toBeNull()
    expect(misfitOf({ name: 'open', inputSchema: { properties: { a: {} }, additionalProperties: true } }, { b: 1 })).toBeNull()
  })
})

describe('a schema that is too long to keep', () => {
  const inner = Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`field_${at}`, { type: 'string', description: 'x'.repeat(100) }]))
  const inputSchema = {
    type: 'object',
    properties: {
      name: { type: 'string', enum: ['a', 'b'] },
      spec: { type: 'object', description: `How it runs. ${'y'.repeat(2_000)}`, properties: inner },
    },
    required: ['name', 'spec'],
    additionalProperties: false,
  }

  it('is kept as it is while it fits', () => {
    expect(schemaWithin(inputSchema, 100_000)).toEqual(inputSchema)
  })

  it('keeps which arguments there are, their kinds and which are needed, and says that it is shortened', () => {
    const short = schemaWithin(inputSchema, 2_000)
    expect(JSON.stringify(short).length).toBeLessThanOrEqual(2_000)
    expect(short).toMatchObject({ properties: { name: inputSchema.properties.name, spec: { type: 'object' } }, required: ['name', 'spec'] })
    expect(JSON.stringify(short)).toContain('How it runs.')
    expect(JSON.stringify(short)).not.toContain('field_0')
    expect(short.description).toContain('Shortened')
    expect(misfitOf({ name: 'workflow', inputSchema: short }, { name: 'a' })).toContain('missing: spec')
    expect(misfitOf({ name: 'workflow', inputSchema: short }, { name: 'a', spec: {}, more: 1 })).toBeNull()
  })

  it('names no arguments where even that is too long', () => {
    const many = Object.fromEntries(Array.from({ length: 500 }, (_, at) => [`argument_${at}`, { type: 'string' }]))
    const short = schemaWithin({ type: 'object', properties: many }, 2_000)
    expect(Object.keys(short)).toEqual(['type', 'description'])
  })
})
