import { beforeEach, describe, expect, it, vi } from 'vitest'

const { captureException, captureServer } = vi.hoisted(() => ({ captureException: vi.fn(), captureServer: vi.fn((_: unknown) => true) }))
vi.mock('@/lib/analytics/posthog-server', () => ({
  captureServer,
  getPosthogServer: () => ({ captureException }),
  serverSuperProperties: () => ({ release: 'test', service: 'workspace' }),
}))

import installOutcome from '../../../../contracts/cad-install-outcome.json'
import { acceptInstallerReport } from './installer-reports'
import { cadInstallerReportSchema } from './report-wire'

const failed = cadInstallerReportSchema.parse(installOutcome.report.example)
const now = new Date(failed.at)
const captured = () => captureServer.mock.calls.map(([capture]) => capture as Record<string, unknown>)

describe('the report an installer sends on itself', () => {
  beforeEach(() => {
    captureServer.mockClear()
    captureException.mockClear()
  })

  it('is kept under its install id alone: no person, no office', () => {
    acceptInstallerReport(failed, now)
    const [event] = captured()
    expect(event).toMatchObject({ distinctId: failed.install, personless: true })
    expect(event).not.toHaveProperty('organizationId')
    const [[, options]] = captureException.mock.calls as [unknown, { distinctId: string; options: object }][]
    expect(options).toMatchObject({ distinctId: failed.install, options: { process_person_profile: false } })
  })

  it('gives a report sent again the id it had, so it is kept once', () => {
    acceptInstallerReport(failed, now)
    acceptInstallerReport(failed, now)
    const [first, again] = captured()
    expect(first.uuid).toBe(again.uuid)
  })
})
