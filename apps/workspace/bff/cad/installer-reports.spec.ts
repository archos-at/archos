import { beforeEach, describe, expect, it, vi } from 'vitest'

const { captureException, captureServer } = vi.hoisted(() => ({ captureException: vi.fn(), captureServer: vi.fn((_: unknown) => true) }))
vi.mock('@/lib/analytics/posthog-server', () => ({
  captureServer,
  getPosthogServer: () => ({ captureException }),
  serverSuperProperties: () => ({ release: 'test', service: 'workspace' }),
}))

import installOutcome from '../../../../contracts/cad-install-outcome.json'
import { acceptInstallerReport, installerFingerprint } from './installer-reports'
import { cadInstallerReportSchema, type CadInstallerReport } from './report-wire'

const failed = cadInstallerReportSchema.parse(installOutcome.report.example)
const done: CadInstallerReport = { ...failed, outcome: 'done', reason: null }
const now = new Date(failed.at)

const captured = () => captureServer.mock.calls.map(([capture]) => capture as Record<string, unknown> & { properties: Record<string, unknown> })
interface Sent {
  distinctId: string
  uuid: string
  options: Record<string, unknown>
  properties: Record<string, unknown>
}
const exceptions = () => captureException.mock.calls.map(([error, options]) => ({ error: error as Error, ...(options as Sent) }))

describe('the report an installer sends on itself', () => {
  beforeEach(() => {
    captureServer.mockClear()
    captureException.mockClear()
  })

  it('is kept under its install id alone: no person, no office', () => {
    acceptInstallerReport(done, now)
    const [event] = captured()
    expect(event).toMatchObject({ event: 'cad_installer_finished', distinctId: failed.install, personless: true, timestamp: now })
    expect(event).not.toHaveProperty('organizationId')
    expect(event.properties).toEqual({
      install_id: failed.install,
      version: '0.1.0.148',
      system: 'windows',
      action: 'install',
      part: 'setup',
      outcome: 'done',
      reason: null,
      archicad_versions: '27,28',
      quiet: true,
    })
    expect(exceptions()).toEqual([])
  })

  it('makes a failed run an issue of its own kind and reason, personless too', () => {
    acceptInstallerReport(failed, now)
    const [exception] = exceptions()
    expect(exception.distinctId).toBe(failed.install)
    expect(exception.options).toEqual({ process_person_profile: false })
    expect(exception.properties).toMatchObject({
      source: 'cad-installer',
      outcome: 'failed',
      reason: 'IOException at Disk.MoveFolder',
      $exception_fingerprint: 'cad|installer|install|failed|IOException at Disk.MoveFolder',
      $issue_name: '[cad] installer: install failed at IOException at Disk.MoveFolder',
    })
    expect(exception.error.stack).toBe('InstallerOutcome: install ended: failed\n    at IOException at Disk.MoveFolder')
    expect(installerFingerprint({ action: 'remove', outcome: 'archicad_open', reason: null })).toBe('cad|installer|remove|archicad_open')
  })

  it('gives a report sent again the id it had, so it is kept once', () => {
    acceptInstallerReport(failed, now)
    acceptInstallerReport(failed, now)
    const [first, again] = captured()
    expect(first.uuid).toBe(again.uuid)
    expect(exceptions()[0].uuid).toBe(exceptions()[1].uuid)
    expect(exceptions()[0].uuid).not.toBe(first.uuid)
  })

  it('takes the time of the run from the computer, unless its clock is a day or more off', () => {
    acceptInstallerReport(done, new Date(Date.parse(failed.at) + 60_000))
    acceptInstallerReport(done, new Date(Date.parse(failed.at) + 2 * 24 * 60 * 60_000))
    const [trusted, distrusted] = captured()
    expect(trusted.timestamp).toEqual(new Date(failed.at))
    expect(distrusted.timestamp).toEqual(new Date(Date.parse(failed.at) + 2 * 24 * 60 * 60_000))
  })
})
