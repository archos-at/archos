/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import { isKnownProvider, resolveBaseUrl } from './providers'

describe('llm-credentials providers', () => {
  it('knows the preset providers', () => {
    expect(isKnownProvider('openrouter')).toBe(true)
    expect(isKnownProvider('azure-openai')).toBe(true)
    expect(isKnownProvider('anthropic')).toBe(false)
  })

  it('resolves preset base URLs and rejects overriding them', () => {
    expect(resolveBaseUrl('openrouter', null)).toBe('https://openrouter.ai/api/v1')
    expect(resolveBaseUrl('openai', undefined)).toBe('https://api.openai.com/v1')
    expect(() => resolveBaseUrl('openrouter', 'https://evil.example/v1')).toThrow(/fixed endpoint/)
  })

  it('requires a base URL for azure/custom and strips trailing slashes', () => {
    expect(() => resolveBaseUrl('custom', null)).toThrow(/requires a base URL/)
    expect(resolveBaseUrl('custom', 'https://gw.example.com/v1/')).toBe('https://gw.example.com/v1')
  })
})
