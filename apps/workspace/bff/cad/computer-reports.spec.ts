import { beforeEach, describe, expect, it, vi } from 'vitest'

const { captureException, captureServer } = vi.hoisted(() => ({ captureException: vi.fn(), captureServer: vi.fn((_: unknown) => true) }))
vi.mock('@/lib/analytics/posthog-server', () => ({
  captureServer,
  getPosthogServer: () => ({ captureException }),
  organizationProperties: (organizationId: string) => ({ organization_id: organizationId, $groups: { organization: organizationId } }),
  serverEventIdentity: (distinctId: string) => ({ distinctId, properties: {}, options: {} }),
  serverSuperProperties: () => ({ release: 'test', service: 'workspace' }),
}))
const officeLevel = vi.hoisted(() => ({ now: 'on' as 'on' | 'errors' | 'off' }))
vi.mock('./office-reports', () => ({ officeReports: vi.fn(async () => officeLevel.now) }))
vi.mock('./computer-facts', async () => {
  const actual = await vi.importActual<typeof import('./computer-facts')>('./computer-facts')
  return { ...actual, recordComputerFacts: vi.fn(async (device, facts) => ({ ...device, ...facts })), findComputer: vi.fn() }
})

import connector from '../../../../contracts/cad-connector.json'
import type { CadDevice } from '@/lib/db/schema/cad'
import { acceptReport, resetFailureWindowsForTests } from './computer-reports'
import type { CadTelemetry } from './machine-telemetry'
import { cadReportSchema, type CadReport } from './report-wire'

const device = { id: '7f1d6a52-36b5-4a3e-9a3f-3c3d2b1a0f11', organizationId: 'org_1', userId: 'user_1', name: 'PC-07', platform: 'windows', model: 'Tower 3', connectorVersion: '0.1.0.147', telemetry: 'on' } as CadDevice

const example = cadReportSchema.parse(connector.examples.reportRequest)
const [done] = example.installs
const failedInstall = { ...done, outcome: 'no_rights', installed: null, at: '2026-12-24T21:00:00Z', install: null } as const
const report = (telemetry: CadTelemetry): CadReport => ({ ...example, telemetry, installs: [done, failedInstall] })
const outcomes = () => captureServer.mock.calls.map(([capture]) => (capture as { properties: { outcome: string } }).properties.outcome)

describe('a report a computer sends on itself', () => {
  beforeEach(() => {
    captureException.mockClear()
    captureServer.mockClear()
    resetFailureWindowsForTests()
    officeLevel.now = 'on'
  })

  it('keeps everything under on, only what failed under errors, and nothing under off, whoever of IT and office chose less', async () => {
    await acceptReport(device, report('on'))
    expect(outcomes()).toEqual(['done', 'no_rights'])
    captureServer.mockClear()
    await acceptReport(device, report('errors'))
    expect(outcomes()).toEqual(['no_rights'])
    captureServer.mockClear()
    captureException.mockClear()
    officeLevel.now = 'off'
    await acceptReport(device, report('on'))
    expect([captureServer.mock.calls, captureException.mock.calls]).toEqual([[], []])
  })

  it('carries neither the name of the computer nor its model', async () => {
    await acceptReport(device, report('on'))
    const sent = JSON.stringify([captureServer.mock.calls, captureException.mock.calls.map(([, options]) => options)])
    expect(sent).not.toContain('PC-07')
    expect(sent).not.toContain('Tower 3')
  })

  it('gives a record sent again the id it had, so it is kept once', async () => {
    await acceptReport(device, report('on'))
    await acceptReport(device, report('on'))
    const ids = captureServer.mock.calls.map(([capture]) => (capture as { uuid: string }).uuid)
    expect(ids[2]).toBe(ids[0])
  })
})
