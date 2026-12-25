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
import { recordComputerFacts } from './computer-facts'
import { acceptReport, FAILURE_BURST, failureFingerprint, resetFailureWindowsForTests, stableEventId } from './computer-reports'
import type { CadTelemetry } from './machine-telemetry'
import { cadReportSchema, type CadReport } from './report-wire'

const device = {
  id: '7f1d6a52-36b5-4a3e-9a3f-3c3d2b1a0f11',
  organizationId: 'org_1',
  userId: 'user_1',
  name: 'PC-07',
  platform: 'windows',
  model: 'Tower 3',
  connectorVersion: '0.1.0.147',
  telemetry: 'on',
  addonVersion: null,
  cadLanguage: null,
} as CadDevice

const example = cadReportSchema.parse(connector.examples.reportRequest)
const [done] = example.installs
const failedInstall = { ...done, outcome: 'no_rights', installed: null, at: '2026-12-24T21:00:00Z', install: null } as const
const report = (telemetry: CadTelemetry, over: Partial<CadReport> = {}): CadReport => ({ ...example, telemetry, installs: [done, failedInstall], ...over })

const events = () => captureServer.mock.calls.map(([capture]) => capture as { event: string; properties: Record<string, unknown> })
const exceptions = () => captureException.mock.calls.map(([error, options]) => ({ error: error as Error, properties: options.properties as Record<string, unknown> }))

describe('a report a computer sends on itself', () => {
  beforeEach(() => {
    captureException.mockClear()
    captureServer.mockClear()
    vi.mocked(recordComputerFacts).mockClear()
    resetFailureWindowsForTests()
    officeLevel.now = 'on'
  })

  it('keeps to the office where it chose less than the IT: nothing under off, only failures under errors', async () => {
    officeLevel.now = 'off'
    await acceptReport(device, report('on'))
    expect(events()).toEqual([])
    expect(exceptions()).toEqual([])
    officeLevel.now = 'errors'
    await acceptReport(device, report('on'))
    expect(events().map(({ event, properties }) => [event, properties.outcome, properties.telemetry])).toEqual([['cad_install_finished', 'no_rights', 'errors']])
    expect(exceptions().length).toBeGreaterThan(0)
  })

  it('first writes what its IT allows and the versions it runs', async () => {
    await acceptReport(device, report('errors'))
    expect(recordComputerFacts).toHaveBeenCalledWith(device, { telemetry: 'errors', addonVersion: '0.1.0.148', cadLanguage: 'AUT' })
  })

  it('with telemetry on keeps every install and every failure, the failure grouped by its place', async () => {
    await acceptReport(device, report('on'))
    expect(events().map(({ event, properties }) => [event, properties.outcome])).toEqual([
      ['cad_install_finished', 'done'],
      ['cad_install_finished', 'no_rights'],
    ])
    expect(exceptions().map(({ properties }) => properties.$exception_fingerprint)).toEqual([
      'cad|installer|install|no_rights',
      'cad|connector|KeyError|element_reads.py:212 < calls.py:131',
    ])
    const [, failure] = exceptions()
    expect(failure.error.name).toBe('KeyError')
    expect(failure.error.stack).toBe('KeyError: during elements\n    at element_reads.py:212:1\n    at calls.py:131:1')
    expect(failure.properties).toMatchObject({
      source: 'cad-computer',
      part: 'connector',
      during: 'elements',
      count: 2,
      organization_id: 'org_1',
      connector_version: '0.1.0.148',
      addon_version: '0.1.0.148',
      archicad_language: 'AUT',
      archicad_version: '29',
      system: 'windows',
      $issue_name: '[cad] KeyError at element_reads.py:212',
    })
  })

  it('leaves a failed install the installer reported itself to that report, joined to it by the install id', async () => {
    await acceptReport(device, report('on', { installs: [{ ...failedInstall, install: done.install }], failures: [] }))
    expect(events().map(({ event, properties }) => [event, properties.outcome, properties.install_id])).toEqual([['cad_install_finished', 'no_rights', done.install]])
    expect(exceptions()).toEqual([])
  })

  it('with telemetry errors keeps only the install that failed and the failures', async () => {
    await acceptReport(device, report('errors'))
    expect(events().map(({ properties }) => properties.outcome)).toEqual(['no_rights'])
    expect(exceptions()).toHaveLength(2)
  })

  it('with telemetry off keeps nothing', async () => {
    await acceptReport(device, report('off'))
    expect(events()).toEqual([])
    expect(exceptions()).toEqual([])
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
    expect(ids[0]).toBe(ids[2])
    expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(stableEventId('a', 'b')).not.toBe(stableEventId('a', 'c'))
  })

  it(`keeps at most ${FAILURE_BURST} failures of one place from one computer an hour`, async () => {
    const [failure] = example.failures
    for (let index = 0; index < FAILURE_BURST + 3; index++) await acceptReport(device, report('on', { installs: [], failures: [{ ...failure, count: index + 1 }] }))
    expect(exceptions().filter(({ properties }) => properties.$exception_fingerprint === failureFingerprint(failure))).toHaveLength(FAILURE_BURST)
    await acceptReport({ ...device, id: 'another' }, report('on', { installs: [], failures: [failure] }))
    expect(exceptions()).toHaveLength(FAILURE_BURST + 1)
  })
})
