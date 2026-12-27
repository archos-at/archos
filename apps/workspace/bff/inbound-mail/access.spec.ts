/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn(async () => ({ role: 'project-editor', closed: true, readsBecauseClosed: false })) }))
vi.mock('@/lib/authz/decide', () => ({ can: vi.fn(async () => true) }))
vi.mock('@/lib/authz/feature-flags', () => ({
  isInboundMailEnabled: (session: { featureFlags: string[] }) => session.featureFlags.includes('inbound-mail'),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { requireAddressManager, requireMailReviewer } from './access'

const on = { userId: 'u', organizationId: 'o', featureFlags: ['inbound-mail'] } as unknown as AuthorizedSession
const off = { userId: 'u', organizationId: 'o', featureFlags: [] } as unknown as AuthorizedSession

beforeEach(() => vi.clearAllMocks())

describe('access to the E-Mail-Eingang', () => {
  it('is not found while the office’s inbound-mail entitlement is off, before any project is asked', async () => {
    await expect(requireMailReviewer(off, 'p')).rejects.toMatchObject({ status: 404 })
    await expect(requireAddressManager(off, 'p')).rejects.toMatchObject({ status: 404 })
    expect(requireProjectAccess).not.toHaveBeenCalled()
  })

  it('asks document write as if the project were open, and says when it is closed', async () => {
    expect(await requireMailReviewer(on, 'p')).toEqual({ closed: true })
    expect(requireProjectAccess).toHaveBeenCalledWith(on, 'p', ['project:documents:write', 'project:edit'], { evenWhenClosed: true })
  })

  it('leaves the address to project managers', async () => {
    await requireAddressManager(on, 'p')
    expect(requireProjectAccess).toHaveBeenCalledWith(on, 'p', 'project:manage')
  })
})
