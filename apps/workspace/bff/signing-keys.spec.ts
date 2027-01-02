/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signingKeysFor, type SigningPurpose } from './signing-keys'
import { FIRST_KEY, SECOND_KEY, stubSigningDeploy } from './signing-keys.fixtures'

const PURPOSES: SigningPurpose[] = ['guest-session', 'agent-confirmation', 'upload-link', 'document-image']

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('the keys the BFF alone signs with', () => {
  it('differ by purpose, and none is the configured key or the shared token', () => {
    stubSigningDeploy({ stage: 'only', key: FIRST_KEY })
    const secrets = PURPOSES.map((purpose) => Buffer.from(signingKeysFor(purpose)!.current.secret as Buffer).toString('base64'))
    expect(new Set([...secrets, FIRST_KEY, process.env.INTERNAL_API_TOKEN]).size).toBe(PURPOSES.length + 2)
  })

  it('have an id that names the key without giving it away', () => {
    stubSigningDeploy({ stage: 'only', key: FIRST_KEY, accepted: SECOND_KEY })
    const { current, find } = signingKeysFor('guest-session')!
    expect(current.id).toMatch(/^[0-9a-f]{16}$/)
    expect(FIRST_KEY).not.toContain(current.id)
    expect(find(current.id)).toEqual(current)
    expect(find('0000000000000000')).toBeNull()
  })

  it('no longer include the shared token once only the own key counts', () => {
    stubSigningDeploy({ stage: 'issue', key: FIRST_KEY })
    expect(signingKeysFor('guest-session')!.find(null)).not.toBeNull()
    stubSigningDeploy({ stage: 'only', key: FIRST_KEY })
    expect(signingKeysFor('guest-session')!.find(null)).toBeNull()
  })

  it.each([
    ['the own key is missing', { stage: 'issue' }],
    ['the own key is too short', { stage: 'only', key: Buffer.alloc(31, 1).toString('base64') }],
    ['the own key is not base64', { stage: 'only', key: `${'not base64! '.repeat(6)}` }],
    ['the stage is unknown', { stage: 'later', key: FIRST_KEY }],
  ])('are none, rather than the shared token, where %s', (_why, deploy) => {
    stubSigningDeploy(deploy)
    expect(signingKeysFor('guest-session')).toBeNull()
  })
})
