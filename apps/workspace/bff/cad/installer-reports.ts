import 'server-only'
import { captureServer, getPosthogServer, serverSuperProperties } from '@/lib/analytics/posthog-server'
import { stableEventId } from './computer-reports'
import type { CadInstallerReport } from './report-wire'

const TRUSTED_CLOCK_MS = 24 * 60 * 60_000

export const installerFingerprint = ({ action, outcome, reason }: Pick<CadInstallerReport, 'action' | 'outcome' | 'reason'>): string =>
  ['cad', 'installer', action, outcome, ...(reason ? [reason] : [])].join('|')

/** When the run ended, as the computer's clock says, unless that clock is a day or more off. */
const endedAt = (report: CadInstallerReport, now: Date): Date => {
  const said = new Date(report.at)
  return Math.abs(said.getTime() - now.getTime()) < TRUSTED_CLOCK_MS ? said : now
}

/** An installer's own word on its run, before any connector runs: kept under its install id alone, which the connector's first report joins to a person. */
export function acceptInstallerReport(report: CadInstallerReport, now = new Date()): void {
  const timestamp = endedAt(report, now)
  const uuid = stableEventId('installer', report.install, report.action, report.outcome, report.at)
  const properties = {
    install_id: report.install,
    version: report.version,
    system: report.system,
    action: report.action,
    part: report.part,
    outcome: report.outcome,
    reason: report.reason,
    archicad_versions: report.archicad.join(','),
    quiet: report.quiet,
  }
  captureServer({ event: 'cad_installer_finished', distinctId: report.install, properties, timestamp, uuid, personless: true })
  if (report.outcome === 'done') return
  const posthog = getPosthogServer()
  if (!posthog) return
  const error = new Error(`${report.action} ended: ${report.outcome}`)
  error.name = 'InstallerOutcome'
  error.stack = [`${error.name}: ${error.message}`, ...(report.reason ? [`    at ${report.reason}`] : [])].join('\n')
  posthog.captureException(error, {
    distinctId: report.install,
    uuid: stableEventId(uuid, 'exception'),
    properties: {
      source: 'cad-installer',
      ...serverSuperProperties(),
      ...properties,
      $exception_fingerprint: installerFingerprint(report),
      $issue_name: `[cad] installer: ${report.action} ${report.outcome}${report.reason ? ` at ${report.reason}` : ''}`,
    },
    options: { process_person_profile: false },
  })
}
