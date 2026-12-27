import 'server-only'
import { createHash } from 'node:crypto'
import { getPosthogServer, organizationProperties, serverEventIdentity, serverSuperProperties } from '@/lib/analytics/posthog-server'
import type { CadDevice } from '@/lib/db/schema/cad'
import { recordComputerFacts, reportedComputer, type CadComputer } from './computer-facts'
import { captureCadStep, computerProperties } from './journey'
import { telemetryAllows } from './machine-telemetry'
import type { CadFailure, CadInstallRecord, CadReport } from './report-wire'

export const FAILURE_BURST = 5
const FAILURE_WINDOW_MS = 60 * 60_000

let windows = new Map<string, { startedAt: number; count: number }>()

const isRateLimited = (key: string, now: number): boolean => {
  const window = windows.get(key)
  if (!window || now - window.startedAt >= FAILURE_WINDOW_MS) {
    windows.set(key, { startedAt: now, count: 1 })
    return false
  }
  window.count += 1
  return window.count > FAILURE_BURST
}

export const resetFailureWindowsForTests = (): void => {
  windows = new Map()
}

/** The same record sent again, because the answer to the first was lost, has the same id: PostHog keeps it once. */
export function stableEventId(...parts: string[]): string {
  const hex = createHash('sha256').update(parts.join('|')).digest('hex')
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export const failureFingerprint = (failure: Pick<CadFailure, 'kind' | 'place'>): string => `cad|connector|${failure.kind}|${failure.place}`
export const installFingerprint = (install: Pick<CadInstallRecord, 'action' | 'outcome'>): string => `cad|installer|${install.action}|${install.outcome}`

const innermost = (place: string): string => place.split(' < ')[0]

function failureAsError({ kind, place, during }: Pick<CadFailure, 'kind' | 'place' | 'during'>): Error {
  const error = new Error(`during ${during}`)
  error.name = kind
  error.stack = [`${kind}: during ${during}`, ...place.split(' < ').map((at) => `    at ${at}:1`)].join('\n')
  return error
}

interface Reported {
  error: Error
  fingerprint: string
  issue: string
  uuid: string
  properties: Record<string, unknown>
}

function captureReported(computer: CadComputer, { error, fingerprint, issue, uuid, properties }: Reported, now: number): boolean {
  const posthog = getPosthogServer()
  if (!posthog || isRateLimited(`${computer.id}|${fingerprint}`, now)) return false
  const identity = serverEventIdentity(computer.owner.userId, computer.owner.organizationId)
  posthog.captureException(error, {
    distinctId: identity.distinctId,
    uuid,
    properties: {
      source: 'cad-computer',
      ...serverSuperProperties(),
      ...organizationProperties(computer.owner.organizationId),
      ...computerProperties(computer),
      ...properties,
      $exception_fingerprint: fingerprint,
      $issue_name: issue,
    },
    options: identity.options,
  })
  return true
}

function noteFailure(computer: CadComputer, failure: CadFailure, now: number): boolean {
  const fingerprint = failureFingerprint(failure)
  return captureReported(
    computer,
    {
      error: failureAsError(failure),
      fingerprint,
      issue: `[cad] ${failure.kind} at ${innermost(failure.place)}`,
      uuid: stableEventId(computer.id, fingerprint, failure.firstAt, failure.lastAt),
      properties: { part: 'connector', during: failure.during, count: failure.count, first_at: failure.firstAt, last_at: failure.lastAt, archicad_version: failure.archicadVersion },
    },
    now
  )
}

/** The installer sends its own failure (installer-reports.ts); the record of an installer without an install id is the only word on one. */
function noteInstall(computer: CadComputer, install: CadInstallRecord, now: number): void {
  const uuid = stableEventId(computer.id, install.action, install.version, install.outcome, install.at)
  captureCadStep({ owner: computer.owner, computer, timestamp: new Date(install.at), uuid }, 'cad_install_finished', {
    action: install.action,
    outcome: install.outcome,
    version: install.version,
    installed_version: install.installed,
    quiet: install.quiet,
    install_id: install.install,
  })
  if (install.install !== null || install.outcome === 'done' || !telemetryAllows(computer.telemetry, 'failure')) return
  const error = new Error(`${install.action} ended: ${install.outcome}`)
  error.name = 'InstallerOutcome'
  error.stack = `${error.name}: ${error.message}`
  captureReported(
    computer,
    {
      error,
      fingerprint: installFingerprint(install),
      issue: `[cad] installer: ${install.action} ${install.outcome}`,
      uuid: stableEventId(uuid, 'exception'),
      properties: { part: 'installer', action: install.action, outcome: install.outcome, version: install.version, quiet: install.quiet, at: install.at },
    },
    now
  )
}

/** Its IT's choice is written first, so the report itself already keeps to it. */
export async function acceptReport(device: CadDevice, report: CadReport, now = new Date()): Promise<void> {
  const recorded = await recordComputerFacts(device, {
    telemetry: report.telemetry,
    ...(report.addonVersion ? { addonVersion: report.addonVersion } : {}),
    ...(report.archicadLanguage ? { cadLanguage: report.archicadLanguage } : {}),
  })
  const computer = { ...(await reportedComputer(recorded)), connectorVersion: report.connectorVersion }
  for (const install of report.installs) noteInstall(computer, install, now.getTime())
  if (!telemetryAllows(computer.telemetry, 'failure')) return
  for (const failure of report.failures) noteFailure(computer, failure, now.getTime())
}
