import { describe, expect, it } from 'vitest'
import connector from '../../../../contracts/cad-connector.json'
import installOutcome from '../../../../contracts/cad-install-outcome.json'
import policy from '../../../../contracts/cad-machine-policy.json'
import { CAD_TELEMETRY } from './machine-telemetry'
import { CAD_INSTALL_ACTIONS, CAD_INSTALL_OUTCOMES, CAD_INSTALLER_SYSTEMS, cadFailureSchema, cadInstallerReportSchema, cadInstallRecordSchema, cadReportSchema } from './report-wire'

const { reportRequest } = connector.examples
const [failure] = reportRequest.failures
const installerReport = installOutcome.report.example

describe('the reports computers and installers send on themselves', () => {
  it('read the examples of the contracts as they stand, with their words, no more and no fewer', () => {
    expect(cadReportSchema.parse(reportRequest)).toEqual(reportRequest)
    expect(cadInstallRecordSchema.parse(installOutcome.example)).toEqual(installOutcome.example)
    expect(cadInstallerReportSchema.parse(installerReport)).toEqual(installerReport)
    expect(Object.keys(installerReport)).toEqual(Object.keys(installOutcome.report.fields))
    expect([...CAD_INSTALL_ACTIONS]).toEqual(installOutcome.actions)
    expect([...CAD_INSTALL_OUTCOMES].sort()).toEqual(Object.keys(installOutcome.outcomes).sort())
    expect([...CAD_INSTALLER_SYSTEMS]).toEqual(installOutcome.report.systems)
    expect([...CAD_TELEMETRY]).toEqual(policy.settings.Telemetry.values)
  })

  it('never carry a folder, a path or the words of a message, where a person’s name or address could stand', () => {
    for (const place of ['C:\\Users\\anna\\calls.py:131', "calls.py:131 KeyError: 'Lindengasse 12'"]) expect(cadFailureSchema.safeParse({ ...failure, place }).success).toBe(false)
    expect(cadFailureSchema.safeParse({ ...failure, kind: 'Lindengasse 12 not found' }).success).toBe(false)
    for (const reason of ['/Users/anna/postinstall:57', "IOException at Disk.MoveFolder: 'Lindengasse 12'"]) {
      expect(cadInstallerReportSchema.safeParse({ ...installerReport, reason }).success).toBe(false)
    }
    expect(cadInstallerReportSchema.safeParse({ ...installerReport, install: 'PC-07' }).success).toBe(false)
  })
})
