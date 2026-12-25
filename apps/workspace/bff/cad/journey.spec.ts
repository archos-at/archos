import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn(() => true) }))
vi.mock('./computer-facts', () => ({ findComputer: vi.fn() }))

import { captureServer } from '@/lib/analytics/posthog-server'
import type { CadComputer } from './computer-facts'
import { findComputer } from './computer-facts'
import { captureCadStep, noteCadStep } from './journey'
import type { CadTelemetry } from './machine-telemetry'

const owner = { organizationId: 'org_1', userId: 'user_1' }
const computer = (telemetry: CadTelemetry): CadComputer => ({ id: 'device-1', owner, platform: 'windows', connectorVersion: '0.1.0.148', addonVersion: '0.1.0.148', cadLanguage: 'AUT', telemetry })
const failedCall = { kind: 'elements', purpose: null, outcome: 'failed', error_code: 'timeout', duration_ms: 1200, waited_ms: 30 } as const
const completedCall = { ...failedCall, outcome: 'completed', error_code: null } as const

describe('the steps of the way with the CAD program', () => {
  beforeEach(() => vi.mocked(captureServer).mockClear())

  it.each([
    ['on', true, true],
    ['errors', false, true],
    ['off', false, false],
  ] as const)('with telemetry %s keeps use: %s, failures: %s', (telemetry, usage, failure) => {
    expect(captureCadStep({ owner, computer: computer(telemetry) }, 'cad_call_finished', completedCall)).toBe(usage)
    expect(captureCadStep({ owner, computer: computer(telemetry) }, 'cad_call_finished', failedCall)).toBe(failure)
  })

  it('keeps nothing of a computer no longer connected: what it allows is not known', async () => {
    vi.mocked(findComputer).mockResolvedValueOnce(null)
    expect(await noteCadStep(owner, { deviceId: 'device-1' }, 'cad_project_linked', { project_kind: 'solo', same_model: false })).toBe(false)
    expect(captureServer).not.toHaveBeenCalled()
  })
})
