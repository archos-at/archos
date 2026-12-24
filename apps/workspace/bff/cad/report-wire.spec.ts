import { describe, expect, it } from 'vitest'
import connector from '../../../../contracts/cad-connector.json'
import installOutcome from '../../../../contracts/cad-install-outcome.json'
import policy from '../../../../contracts/cad-machine-policy.json'
import { CAD_TELEMETRY } from './machine-telemetry'
import { CAD_INSTALL_ACTIONS, CAD_INSTALL_OUTCOMES, CAD_REPORT_LIMITS, cadFailureSchema, cadInstallRecordSchema, cadReportSchema } from './report-wire'

const { reportRequest } = connector.examples
const [failure] = reportRequest.failures

describe('the report a computer sends on itself', () => {
  it('reads the example of the contract as it stands', () => {
    expect(cadReportSchema.parse(reportRequest)).toEqual(reportRequest)
    expect(cadInstallRecordSchema.parse(installOutcome.example)).toEqual(installOutcome.example)
  })

  it('knows the actions and outcomes the installers write, no more and no fewer', () => {
    expect([...CAD_INSTALL_ACTIONS]).toEqual(installOutcome.actions)
    expect([...CAD_INSTALL_OUTCOMES].sort()).toEqual(Object.keys(installOutcome.outcomes).sort())
  })

  it('knows the telemetry settings of the machine policy', () => {
    expect([...CAD_TELEMETRY]).toEqual(policy.settings.Telemetry.values)
  })

  it.each([
    ['a folder', 'C:\\Users\\anna\\calls.py:131'],
    ['a path', '/home/anna/calls.py:131'],
    ['a message', "calls.py:131 KeyError: 'Lindengasse 12'"],
    ['no line', 'calls.py'],
  ])('takes a place only as file names and lines, never %s', (_, place) => {
    expect(cadFailureSchema.safeParse({ ...failure, place }).success).toBe(false)
  })

  it('takes a kind only as the name of an error', () => {
    expect(cadFailureSchema.safeParse({ ...failure, kind: 'Lindengasse 12 not found' }).success).toBe(false)
  })

  it('refuses more failures than one report carries', () => {
    const many = Array.from({ length: CAD_REPORT_LIMITS.failures + 1 }, () => failure)
    expect(cadReportSchema.safeParse({ ...reportRequest, failures: many }).success).toBe(false)
  })

  it('refuses a failure that ends before it begins', () => {
    expect(cadFailureSchema.safeParse({ ...failure, firstAt: failure.lastAt, lastAt: failure.firstAt }).success).toBe(false)
  })
})
