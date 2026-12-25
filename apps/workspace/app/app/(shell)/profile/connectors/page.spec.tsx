import { beforeEach, describe, expect, test, vi } from 'vitest'

const enabled = vi.hoisted(() => vi.fn())
const session = vi.hoisted(() => ({ organizationId: 'org-1', userId: 'u-1' }))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND') } }))
vi.mock('@/lib/auth/require-auth', () => ({ withPageSession: (page: (of: typeof session) => unknown) => page(session) }))
vi.mock('@/lib/authz/feature-flags', () => ({ isConnectorsEnabled: enabled }))
vi.mock('@/i18n/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/features/connectors', () => ({ ConnectorsWindow: () => null }))
vi.mock('@/components/shell', () => ({ BackLink: () => null, ShellContent: () => null }))

import OwnConnectorsPage from './page'

beforeEach(() => enabled.mockReset())

describe('one’s own connectors', () => {
  test('is not there for an office without connectors', async () => {
    enabled.mockReturnValue(false)
    await expect(OwnConnectorsPage()).rejects.toThrow('NEXT_NOT_FOUND')
    expect(enabled).toHaveBeenCalledWith(session)
  })

  test('renders once they are switched on', async () => {
    enabled.mockReturnValue(true)
    await expect(OwnConnectorsPage()).resolves.toBeTruthy()
  })
})
