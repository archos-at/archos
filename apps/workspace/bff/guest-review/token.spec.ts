/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { hashLinkToken, mintLinkToken, selectorOf, tokenMatches } from './token'

describe('a guest link token', () => {
  it('is 48 random bytes, a selector to find it by and a hash to check it, never the same twice', () => {
    const tokens = Array.from({ length: 50 }, mintLinkToken)
    for (const { token, selector, hash } of tokens) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{65}$/)
      expect(Buffer.from(token.slice(22), 'base64url')).toHaveLength(32)
      expect(selectorOf(token)).toBe(selector)
      expect(hash).toBe(hashLinkToken(token))
      expect(hash).toMatch(/^[0-9a-f]{64}$/)
      expect(hash).not.toContain(token)
    }
    expect(new Set(tokens.map((minted) => minted.token)).size).toBe(50)
    expect(new Set(tokens.map((minted) => minted.selector)).size).toBe(50)
  })

  it('matches only its own hash', () => {
    const minted = mintLinkToken()
    const other = mintLinkToken()
    expect(tokenMatches(minted.token, minted.hash)).toBe(true)
    expect(tokenMatches(minted.token, other.hash)).toBe(false)
    expect(tokenMatches(`${minted.selector}${other.token.slice(22)}`, minted.hash)).toBe(false)
  })

  it('matches nothing when there is no stored hash, and still compares', () => {
    const minted = mintLinkToken()
    expect(tokenMatches(minted.token, null)).toBe(false)
    expect(tokenMatches(minted.token, '0'.repeat(64))).toBe(false)
  })

  it('has no selector unless it has the shape of a token', () => {
    expect(selectorOf('')).toBeNull()
    expect(selectorOf('a'.repeat(64))).toBeNull()
    expect(selectorOf('a'.repeat(66))).toBeNull()
    expect(selectorOf(`${'a'.repeat(64)}/`)).toBeNull()
    expect(selectorOf("' OR 1=1 --")).toBeNull()
  })
})
