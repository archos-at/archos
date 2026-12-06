import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const SELECTOR_BYTES = 16
const VERIFIER_BYTES = 32
const SELECTOR_LENGTH = 22
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{65}$/
const HASH_DOMAIN = 'guest-link:v1:'

export interface MintedLinkToken {
  /** Goes into the link the office hands over, once. */
  token: string
  selector: string
  hash: string
}

export function hashLinkToken(token: string): string {
  return createHash('sha256').update(`${HASH_DOMAIN}${token}`, 'utf8').digest('hex')
}

export function mintLinkToken(): MintedLinkToken {
  const selector = randomBytes(SELECTOR_BYTES).toString('base64url')
  const verifier = randomBytes(VERIFIER_BYTES).toString('base64url')
  const token = `${selector}${verifier}`
  return { token, selector, hash: hashLinkToken(token) }
}

export function selectorOf(token: string): string | null {
  return TOKEN_SHAPE.test(token) ? token.slice(0, SELECTOR_LENGTH) : null
}

const NO_HASH = '0'.repeat(64)

/** Compares in constant time, and costs the same when there is no stored hash to compare with. */
export function tokenMatches(token: string, storedHash: string | null): boolean {
  const presented = Buffer.from(hashLinkToken(token), 'hex')
  const stored = Buffer.from(storedHash ?? NO_HASH, 'hex')
  const same = presented.length === stored.length && timingSafeEqual(presented, stored)
  return same && storedHash !== null
}
