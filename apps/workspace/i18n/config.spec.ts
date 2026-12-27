/**
 * @vitest-environment node
 */
import { describe, test, expect } from 'vitest'
import { resolveLocale, defaultLocale } from './config'

describe('resolveLocale', () => {
  test('matches the primary subtag of a BCP-47 tag', () => {
    expect(resolveLocale('de-DE')).toBe('de')
    expect(resolveLocale('en-US')).toBe('en')
  })

  test('falls back to the default for anything unsupported', () => {
    expect(resolveLocale('fr-FR')).toBe(defaultLocale)
    expect(resolveLocale(null)).toBe(defaultLocale)
    expect(resolveLocale(123)).toBe(defaultLocale)
  })
})
