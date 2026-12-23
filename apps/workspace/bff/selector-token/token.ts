import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const SELECTOR_BYTES = 16
const VERIFIER_BYTES = 32
const SELECTOR_LENGTH = 22
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{65}$/
const NO_HASH = '0'.repeat(64)

export interface MintedToken {
  /** Handed over once; only its selector and hash are kept. */
  token: string
  selector: string
  hash: string
}

export interface SelectorTokens {
  mint(): MintedToken
  hash(token: string): string
  matches(token: string, storedHash: string | null): boolean
}

export function selectorOf(token: string): string | null {
  return TOKEN_SHAPE.test(token) ? token.slice(0, SELECTOR_LENGTH) : null
}

/** `matches` compares in constant time, and costs the same when there is no stored hash to compare with. */
export function selectorTokens(hashDomain: string): SelectorTokens {
  const hash = (token: string): string => createHash('sha256').update(`${hashDomain}${token}`, 'utf8').digest('hex')
  return {
    hash,
    mint() {
      const selector = randomBytes(SELECTOR_BYTES).toString('base64url')
      const token = `${selector}${randomBytes(VERIFIER_BYTES).toString('base64url')}`
      return { token, selector, hash: hash(token) }
    },
    matches(token, storedHash) {
      const presented = Buffer.from(hash(token), 'hex')
      const stored = Buffer.from(storedHash ?? NO_HASH, 'hex')
      const same = presented.length === stored.length && timingSafeEqual(presented, stored)
      return same && storedHash !== null
    },
  }
}
