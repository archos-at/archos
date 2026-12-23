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
const STUDIO = '0b8f2a8e-5a1c-4c62-9f0e-3d7d0e6b1a11'
const seen = (id: string, lastSeenAt: Date | null, model: string | null, platform = 'windows') => ({
  id,
  name: `DESKTOP-${id.slice(0, 6).toUpperCase()}`,
  model,
  platform,
  createdAt: NOW,
  connectedAt: NOW,
  lastSeenAt,
  problem: null,
})

beforeEach(() => {
  vi.stubEnv('CAD_INSTALLER_WINDOWS_URL', 'https://files.example/setup.exe')
  vi.stubEnv('CAD_INSTALLER_MACOS_URL', '')
  vi.mocked(isCadConnectorEnabled).mockReturnValue(true)
  vi.mocked(listDevices)
    .mockReset()
    .mockResolvedValue([seen(STUDIO, NOW, 'ThinkPad X1'), seen('5c1d9e44-2b7a-4e0d-8a3f-6f1e2d3c4b5a', null, null, 'macos')] as never)
})
afterEach(() => vi.unstubAllEnvs())

describe('how the asker stands with the CAD program', () => {
  it('names the asker’s own computers as their list does, never by the network name, and which of them answer', async () => {
    const standing = await cadStandingForTurn(SESSION, true, null, NOW)
    expect(standing).toEqual({
      switchedOn: true,
      systems: ['windows'],
      computers: [
        { label: 'ThinkPad X1', live: true, asking: false },
        { label: 'Mac', live: false, asking: false },
      ],
    })
    expect(JSON.stringify(standing)).not.toContain('DESKTOP-')
    expect(listDevices).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org_1', userId: 'user_1' }))
  })

  it('knows the computer the question was typed on', async () => {
    const { computers } = await cadStandingForTurn(SESSION, true, STUDIO, NOW)
    expect(computers?.map(({ asking }) => asking)).toEqual([true, false])
  })

  it('does not read them where others follow the conversation, nor where the office does not have it', async () => {
    expect(await cadStandingForTurn(SESSION, false, STUDIO, NOW)).toMatchObject({ switchedOn: true, computers: null })
    vi.mocked(isCadConnectorEnabled).mockReturnValue(false)
    expect(await cadStandingForTurn(SESSION, true, STUDIO, NOW)).toEqual({ switchedOn: false, systems: [], computers: null })
    expect(listDevices).not.toHaveBeenCalled()
  })
})
