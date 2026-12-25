import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn(() => true) }))
vi.mock('./computer-facts', () => ({ findComputer: vi.fn() }))

import { captureServer } from '@/lib/analytics/posthog-server'
import type { CadComputer } from './computer-facts'
import { findComputer } from './computer-facts'
import { captureCadStep, noteCadStep, signalOf } from './journey'
import type { CadTelemetry } from './machine-telemetry'

const owner = { organizationId: 'org_1', userId: 'user_1' }
const computer = (telemetry: CadTelemetry): CadComputer => ({
  id: 'device-1',
  owner,
  platform: 'windows',
  connectorVersion: '0.1.0.148',
  addonVersion: '0.1.0.148',
  cadLanguage: 'AUT',
  telemetry,
})
const failedCall = { kind: 'elements', purpose: null, outcome: 'failed', error_code: 'timeout', duration_ms: 1200, waited_ms: 30 } as const
const completedCall = { ...failedCall, outcome: 'completed', error_code: null } as const

describe('the steps of the way with the CAD program', () => {
  beforeEach(() => vi.mocked(captureServer).mockClear())

  it('counts what went wrong as a failure, everything else as use', () => {
    expect(signalOf('cad_call_finished', failedCall)).toBe('failure')
    expect(signalOf('cad_call_finished', completedCall)).toBe('usage')
    expect(signalOf('cad_install_finished', { action: 'install', outcome: 'no_rights', version: '1', installed_version: null, quiet: true, install_id: null })).toBe('failure')
    expect(signalOf('cad_install_finished', { action: 'install', outcome: 'done', version: '1', installed_version: '1', quiet: true, install_id: null })).toBe('usage')
    expect(signalOf('cad_change_refused', { code: 'drift', changed: 'none', card_open: false })).toBe('failure')
    expect(signalOf('cad_change_applied', { rows: 3, also_changed: 0 })).toBe('usage')
  })

  it.each([
    ['on', true, true],
    ['errors', false, true],
    ['off', false, false],
  ] as const)('with telemetry %s keeps use: %s, failures: %s', (telemetry, usage, failure) => {
    expect(captureCadStep({ owner, computer: computer(telemetry) }, 'cad_call_finished', completedCall)).toBe(usage)
    expect(captureCadStep({ owner, computer: computer(telemetry) }, 'cad_call_finished', failedCall)).toBe(failure)
  })

  it('carries the organization, the system and the versions, and nothing that names the computer', () => {
    captureCadStep({ owner, computer: computer('on'), program: { cadVersion: '29', tapirVersion: '1.2.1' } }, 'cad_call_finished', completedCall)
    expect(vi.mocked(captureServer).mock.calls[0][0]).toEqual({
      event: 'cad_call_finished',
      distinctId: 'user_1',
      organizationId: 'org_1',
      properties: {
        ...completedCall,
        computer_id: 'device-1',
        system: 'windows',
        connector_version: '0.1.0.148',
        addon_version: '0.1.0.148',
        archicad_language: 'AUT',
        archicad_version: '29',
        tapir_version: '1.2.1',
        telemetry: 'on',
      },
      timestamp: undefined,
      uuid: undefined,
    })
  })

  it('keeps a download, which no computer made yet', () => {
    expect(captureCadStep({ owner, computer: null }, 'cad_installer_downloaded', { system: 'macos', version: '0.1.0.148', signed: true })).toBe(true)
  })

  it('keeps nothing of a computer no longer connected: what it allows is not known', async () => {
    vi.mocked(findComputer).mockResolvedValueOnce(null)
    expect(await noteCadStep(owner, { deviceId: 'device-1' }, 'cad_project_linked', { project_kind: 'solo', same_model: false })).toBe(false)
    expect(captureServer).not.toHaveBeenCalled()
  })
})
