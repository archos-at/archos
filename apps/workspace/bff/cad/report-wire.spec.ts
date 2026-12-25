import { describe, expect, it } from 'vitest'
import connector from '../../../../contracts/cad-connector.json'
import installOutcome from '../../../../contracts/cad-install-outcome.json'
import policy from '../../../../contracts/cad-machine-policy.json'
import { CAD_TELEMETRY } from './machine-telemetry'
import {
  CAD_INSTALL_ACTIONS,
  CAD_INSTALL_OUTCOMES,
  CAD_INSTALLER_PARTS,
  CAD_INSTALLER_SYSTEMS,
  CAD_REPORT_LIMITS,
  cadFailureSchema,
  cadInstallerReportSchema,
  cadInstallRecordSchema,
  cadReportSchema,
} from './report-wire'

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

describe('the report an installer sends on itself', () => {
  const { example } = installOutcome.report

  it('reads the example of the contract as it stands, in its fields', () => {
    expect(cadInstallerReportSchema.parse(example)).toEqual(example)
    expect(Object.keys(example)).toEqual(Object.keys(installOutcome.report.fields))
    expect([...CAD_INSTALLER_SYSTEMS]).toEqual(installOutcome.report.systems)
    expect([...CAD_INSTALLER_PARTS]).toEqual(Object.keys(installOutcome.report.parts))
  })

  it.each(Object.values(installOutcome.report.reasons))('takes a reason such as %s', (reason) => {
    expect(cadInstallerReportSchema.safeParse({ ...example, reason }).success).toBe(true)
  })

  it.each([
    ['a path', 'C:\\Users\\anna\\setup.exe at Disk.MoveFolder'],
    ['a folder', '/Users/anna/postinstall:57'],
    ['a message', "IOException at Disk.MoveFolder: 'Lindengasse 12'"],
    ['no step', 'IOException'],
  ])('never takes %s for a reason', (_, reason) => {
    expect(cadInstallerReportSchema.safeParse({ ...example, reason }).success).toBe(false)
  })

  it('gives a reason only for a failed run', () => {
    expect(cadInstallerReportSchema.safeParse({ ...example, outcome: 'no_rights' }).success).toBe(false)
    expect(cadInstallerReportSchema.safeParse({ ...example, outcome: 'no_rights', reason: null }).success).toBe(true)
  })

  it.each([
    ['an install id in capitals', { install: example.install.toUpperCase() }],
    ['a computer name for an install id', { install: 'PC-07' }],
    ['a version that is a name', { version: 'Anna' }],
    ['a person for a system', { system: 'anna' }],
  ])('refuses %s', (_, over) => {
    expect(cadInstallerReportSchema.safeParse({ ...example, ...over }).success).toBe(false)
  })

  it('reads the record of an installer before the install id, and joins one that has it', () => {
    const { install: _, ...earlier } = installOutcome.example
    expect(cadInstallRecordSchema.parse(earlier).install).toBeNull()
    expect(cadInstallRecordSchema.parse(installOutcome.example).install).toBe(example.install)
  })
})
