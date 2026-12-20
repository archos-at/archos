/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { submitProductFeedbackSchema } from './types'

const base = { kind: 'idea', message: 'Bitte eine Exportfunktion für Pläne.' }

describe('submitProductFeedbackSchema', () => {
  it("keeps the browser's replay session when it is id-shaped, and drops anything else", () => {
    const parse = (sessionId: string) => submitProductFeedbackSchema.parse({ ...base, posthog: { sessionId } }).posthog
    expect(parse('0199f9a0-0000-7000-8000-00000000c1a0')).toEqual({ sessionId: '0199f9a0-0000-7000-8000-00000000c1a0' })
    expect(parse('javascript:alert(1)')).toEqual({ sessionId: null })
  })

  it('keeps an app path and drops anything that is not one, instead of refusing the report', () => {
    const parse = (pagePath: string) => submitProductFeedbackSchema.parse({ ...base, pagePath }).pagePath
    expect(parse('/app/projects/123/chat')).toBe('/app/projects/123/chat')
    expect(parse('https://evil.test/app')).toBeNull()
    expect(parse('/app?token=secret')).toBeNull()
  })
})
