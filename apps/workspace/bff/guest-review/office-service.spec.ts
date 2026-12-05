/**
 * @vitest-environment node
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { FeatureDisabledError } from '@/lib/authz/feature-disabled-error'

vi.mock('server-only', () => ({}))
const requireWritableDocument = vi.hoisted(() => vi.fn())
vi.mock('@/lib/annotations/annotation-access', () => ({ requireWritableDocument }))

import { inviteGuest } from './office-service'

const session = (featureFlags: string[]) =>
  ({ organizationId: 'org_a', userId: 'user_a', featureFlags }) as unknown as AuthorizedSession

describe('inviting a guest', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    requireWritableDocument.mockReset()
  })

  it('mints no link while review-invites is off, and reads nothing first', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    const invite = inviteGuest(session([]), 'doc_a', { name: 'Lena Gruber', role: 'responds', expiresInDays: 30 }, 'https://app.test')
    await expect(invite).rejects.toBeInstanceOf(FeatureDisabledError)
    await expect(invite).rejects.toMatchObject({ status: 403, feature: 'review-invites' })
    expect(requireWritableDocument).not.toHaveBeenCalled()
  })

  it('goes on to the document once review-invites is on', async () => {
    vi.stubEnv('REQUIRE_AUTH', 'true')
    requireWritableDocument.mockRejectedValue(new Error('read the document'))
    const invite = inviteGuest(session(['review-invites']), 'doc_a', { name: 'Lena Gruber', role: 'responds', expiresInDays: 30 }, 'https://app.test')
    await expect(invite).rejects.toThrow('read the document')
    expect(requireWritableDocument).toHaveBeenCalledOnce()
  })
})
