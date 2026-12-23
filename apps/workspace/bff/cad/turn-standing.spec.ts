// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./device-repository', async (original) => ({ ...(await original<object>()), listDevices: vi.fn() }))
vi.mock('@/lib/authz/feature-flags', async (original) => ({ ...(await original<object>()), isCadConnectorEnabled: vi.fn() }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { isCadConnectorEnabled } from '@/lib/authz/feature-flags'
import { listDevices } from './device-repository'
import { cadStandingForTurn } from './turn-standing'

const SESSION = { userId: 'user_1', organizationId: 'org_1' } as AuthorizedSession
const NOW = new Date('2026-12-22T12:00:00Z')
const seen = (lastSeenAt: Date | null, name: string) => ({ id: name, name, platform: 'windows', createdAt: NOW, connectedAt: NOW, lastSeenAt, problem: null })

beforeEach(() => {
  vi.stubEnv('CAD_INSTALLER_WINDOWS_URL', 'https://files.example/setup.exe')
  vi.stubEnv('CAD_INSTALLER_MACOS_URL', '')
  vi.mocked(isCadConnectorEnabled).mockReturnValue(true)
  vi.mocked(listDevices).mockReset().mockResolvedValue([seen(NOW, 'Studio'), seen(null, 'Laptop')] as never)
})
afterEach(() => vi.unstubAllEnvs())

describe('how the asker stands with the CAD program', () => {
  it('reads the asker’s own computers, and which of them answer', async () => {
    expect(await cadStandingForTurn(SESSION, true, NOW)).toEqual({
      switchedOn: true,
      systems: ['windows'],
      computers: [{ name: 'Studio', live: true }, { name: 'Laptop', live: false }],
    })
    expect(listDevices).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org_1', userId: 'user_1' }))
  })

  it('does not read them where others follow the conversation, nor where the office does not have it', async () => {
    expect(await cadStandingForTurn(SESSION, false, NOW)).toMatchObject({ switchedOn: true, computers: null })
    vi.mocked(isCadConnectorEnabled).mockReturnValue(false)
    expect(await cadStandingForTurn(SESSION, true, NOW)).toEqual({ switchedOn: false, systems: [], computers: null })
    expect(listDevices).not.toHaveBeenCalled()
  })
})
