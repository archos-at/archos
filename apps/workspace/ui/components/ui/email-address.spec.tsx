import { describe, expect, it } from 'vitest'
import { emailAddressSegments } from './email-address'

describe('emailAddressSegments', () => {
  it('keeps every character, and a plain address breaks only before the @', () => {
    for (const address of ['project+k3x7q2m9p4ab@inbox.example.org', 'a.b+c+d@example.org', 'kontakt@example.org', 'no-at-sign']) {
      expect(emailAddressSegments(address).join('')).toBe(address)
    }
    expect(emailAddressSegments('kontakt@example.org')).toEqual(['kontakt', '@example.org'])
  })
})
