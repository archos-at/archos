import { createHash, randomBytes } from 'node:crypto'
import { selectorTokens } from '@/lib/selector-token/token'
import { FILE_SERVER_LIMITS } from './wire'

export const serverTokens = selectorTokens('file-server:v1:')

export const CODE_LIFETIME_MS = FILE_SERVER_LIMITS.codeMinutes * 60_000
export const LINK_LIFETIME_MS = 7 * 24 * 60 * 60_000

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CODE_LENGTH = 20
const GROUP = /.{5}(?=.)/g
const READ_AS: Readonly<Record<string, string>> = { I: '1', L: '1', O: '0' }

export function mintCode(): string {
  const drawn = [...randomBytes(CODE_LENGTH)].map((byte) => ALPHABET[byte % ALPHABET.length]).join('')
  return drawn.replace(GROUP, '$&-')
}

/** The hash a code is kept and found by, however it was typed. Null for what can be no code. */
export function codeHashOf(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, '').replace(/[ILO]/g, (letter) => READ_AS[letter])
  if (code.length !== CODE_LENGTH || [...code].some((letter) => !ALPHABET.includes(letter))) return null
  return createHash('sha256').update(`file-server-code:v1:${code}`, 'utf8').digest('hex')
}
