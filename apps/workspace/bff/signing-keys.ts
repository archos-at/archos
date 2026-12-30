import { createHmac } from 'node:crypto'
import { usableInternalSecret } from '@/lib/internal-auth'

export type SigningPurpose = 'guest-session' | 'agent-confirmation' | 'upload-link' | 'document-image'

/** `accept` signs with the shared token and reads both, `issue` signs with the own key and reads both, `only` reads the own key's alone. */
const STAGES = ['accept', 'issue', 'only'] as const
type Stage = (typeof STAGES)[number]

export interface SigningKey {
  /** Null for the shared internal token, whose signatures carry no key id. */
  readonly id: string | null
  readonly secret: string | Buffer
}

export interface SigningKeys {
  readonly current: SigningKey
  find(id: string | null): SigningKey | null
}

const MIN_KEY_BYTES = 32
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

const reported = new Set<string>()

function report(problem: string): null {
  if (!reported.has(problem)) {
    reported.add(problem)
    console.error(`[signing-keys] ${problem}`)
  }
  return null
}

function stage(): Stage | null {
  const set = process.env.INTERNAL_AUTH_STAGE || 'accept'
  return STAGES.find((known) => known === set) ?? report(`INTERNAL_AUTH_STAGE must be one of ${STAGES.join(', ')}; nothing is signed`)
}

function ownKey(env: 'BFF_SIGNING_KEY' | 'BFF_ACCEPTED_SIGNING_KEY', purpose: SigningPurpose): SigningKey | null {
  const set = process.env[env]
  if (!set) return null
  const root = Buffer.from(set, 'base64')
  if (!BASE64_PATTERN.test(set) || root.length < MIN_KEY_BYTES) return report(`${env} must be at least ${MIN_KEY_BYTES} bytes in base64`)
  const derived = (label: string) => createHmac('sha256', root).update(label, 'utf8').digest()
  return { id: derived('key-id:v1').toString('hex').slice(0, 16), secret: derived(`signing-key:v1:${purpose}`) }
}

export function signingKeysFor(
  purpose: SigningPurpose,
  fromSharedToken: (token: string) => string | Buffer = (token) => token,
): SigningKeys | null {
  const at = stage()
  if (!at) return null
  const token = at === 'only' ? null : usableInternalSecret()
  const shared: SigningKey | null = token ? { id: null, secret: fromSharedToken(token) } : null
  const own = ownKey('BFF_SIGNING_KEY', purpose)
  const current = at === 'accept' ? shared : (own ?? report(`BFF_SIGNING_KEY is not usable at stage ${at}; nothing is signed`))
  if (!current) return null
  const accepted = [shared, own, ownKey('BFF_ACCEPTED_SIGNING_KEY', purpose)].filter((key) => key !== null)
  return { current, find: (id) => accepted.find((key) => key.id === id) ?? null }
}
