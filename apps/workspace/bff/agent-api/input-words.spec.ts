/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { AGENT_OPERATIONS } from './catalog'
import { flatFieldsOf } from './flat-input'
import { accepts } from './input-fields'
import { describedWords, takesWords } from './input-words'

describe('takesWords', () => {
  it.each([
    ['a day by pattern', z.string().regex(/^\d{4}-\d{2}-\d{2}$/), 'a date (YYYY-MM-DD)'],
    ['a day by format', z.iso.date(), 'a date (YYYY-MM-DD)'],
    ['a day or null', z.iso.date().nullable(), 'a date (YYYY-MM-DD), or null'],
    ['a month', z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), 'a month (YYYY-MM)'],
    ['a moment', z.iso.datetime(), 'a time (ISO 8601)'],
    ['a web address', z.url(), 'a URL'],
    ['another written form', z.string().regex(/^[A-Z]{2}$/), 'text matching ^[A-Z]{2}$'],
    ['a short written form', z.string().max(64).regex(/^[a-z-]+$/), 'text up to 64 characters matching ^[a-z-]+$'],
    ['free text', z.string().max(200), 'text up to 200 characters'],
  ])('says what %s takes', (_label, schema, words) => {
    expect(takesWords([schema])).toBe(words)
  })

  it('calls every field a date that is described as YYYY-MM-DD and refuses other text', () => {
    const fields = AGENT_OPERATIONS.flatMap((op) => [...flatFieldsOf(op).known].map(([name, { schemas }]) => ({ name: `${op.name}.${name}`, schemas })))
    const days = fields.filter(({ schemas }) => /YYYY-MM-DD/.test(describedWords(schemas)) && !schemas.some((schema) => accepts(schema, '-7d')))
    expect(days.length).toBeGreaterThan(0)
    expect(days.filter(({ schemas }) => !takesWords(schemas).includes('a date (YYYY-MM-DD)')).map(({ name }) => name)).toEqual([])
  })
})
