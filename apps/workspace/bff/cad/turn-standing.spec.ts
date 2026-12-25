// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./device-repository', async (original) => ({ ...(await original<object>()), listDevices: vi.fn() }))
vi.mock('@/lib/authz/feature-flags', async (original) => ({ ...(await original<object>()), isCadConnectorEnabled: vi.fn(() => true) }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { listDevices } from './device-repository'
import { cadStandingForTurn } from './turn-standing'

const SESSION = { userId: 'user_1', organizationId: 'org_1' } as AuthorizedSession
const NOW = new Date('2026-12-22T12:00:00Z')
const STUDIO = '0b8f2a8e-5a1c-4c62-9f0e-3d7d0e6b1a11'

beforeEach(() => {
  vi.stubEnv('CAD_INSTALLER_WINDOWS_URL', 'https://files.example/setup.exe')
  vi.mocked(listDevices)
    .mockReset()
    .mockResolvedValue([{ id: STUDIO, name: 'DESKTOP-0B8F2A', model: 'ThinkPad X1', platform: 'windows', createdAt: NOW, connectedAt: NOW, lastSeenAt: NOW, problem: null }] as never)
})
afterEach(() => vi.unstubAllEnvs())

describe('what the agent hears of the asker’s CAD program', () => {
  it('names the asker’s own computers as their list does, never by the network name', async () => {
    const standing = await cadStandingForTurn(SESSION, true, STUDIO, NOW)
    expect(standing.computers).toEqual([{ label: 'ThinkPad X1', live: true, asking: true }])
    expect(JSON.stringify(standing)).not.toContain('DESKTOP-')
    expect(listDevices).toHaveBeenCalledWith(expect.objectContaining({ organizationId: 'org_1', userId: 'user_1' }))
  })

  it('reads none of them where others follow the conversation', async () => {
    expect(await cadStandingForTurn(SESSION, false, STUDIO, NOW)).toMatchObject({ computers: null })
    expect(listDevices).not.toHaveBeenCalled()
  })
})
