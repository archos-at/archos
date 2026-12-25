import 'server-only'
import { captureServer } from '@/lib/analytics/posthog-server'
import { findComputer, type CadComputer, type CadProgram } from './computer-facts'
import type { EndedBecause } from './device-ending'
import type { CadOwner } from './live'
import { telemetryAllows, type CadSignal } from './machine-telemetry'
import type { CadInstallOutcome } from './report-wire'
import type { CadUpdateOutcome, CadUpdatePart } from './update-wire'
import type { CadCallKind, CadErrorCode, CadTakeBack } from './wire'

export type CadCallEnd = 'completed' | 'failed' | 'lost'
export type CadTakenBackBy = 'written' | 'undone_in_program' | 'already_former'
interface CadUpdateStep {
  version: string
  from_version: string | null
  part: CadUpdatePart
  reason: string | null
}
type CadUpdateSteps = { [O in CadUpdateOutcome as `cad_update_${O}`]: CadUpdateStep }

/** Each step of a person's way with the CAD program, and all it carries: codes, versions, counts, durations; never a name, text, path or value. */
export interface CadJourney extends CadUpdateSteps {
  cad_installer_downloaded: { system: string; version: string | null; signed: boolean }
  cad_install_finished: { action: 'install' | 'remove'; outcome: CadInstallOutcome; version: string; installed_version: string | null; quiet: boolean; install_id: string | null }
  cad_computer_connected: { again: boolean }
  cad_computer_online: { connector_changed: boolean }
  cad_connection_ended: { by: EndedBecause }
  cad_project_linked: { project_kind: string; same_model: boolean }
  cad_copy_answered: { shares: boolean }
  cad_call_finished: { kind: CadCallKind | string; purpose: string | null; outcome: CadCallEnd; error_code: CadErrorCode | null; duration_ms: number | null; waited_ms: number | null }
  cad_change_previewed: { rows: number; rehearsed: boolean; take_back: CadTakeBack; cautions: number; replaces: number }
  cad_change_approved: { rows: number; left_out: number }
  cad_change_applied: { rows: number; also_changed: number }
  cad_change_read_back: { confirmed: number; unconfirmed: number }
  cad_change_taken_back: { by: CadTakenBackBy }
  cad_change_refused: { code: CadErrorCode; changed: 'none' | 'unknown'; card_open: boolean }
  cad_change_dismissed: { by: 'person' | 'agent' }
}
export type CadStep = keyof CadJourney

const FAILS: { [S in CadStep]?: (properties: CadJourney[S]) => boolean } = {
  cad_install_finished: ({ outcome }) => outcome !== 'done',
  cad_call_finished: ({ outcome }) => outcome !== 'completed',
  cad_change_refused: () => true,
  cad_update_failed: () => true,
  cad_update_rolled_back: () => true,
}

export function signalOf<S extends CadStep>(step: S, properties: CadJourney[S]): CadSignal {
  const fails = FAILS[step] as ((said: CadJourney[S]) => boolean) | undefined
  return fails?.(properties) ? 'failure' : 'usage'
}

export const computerProperties = (computer: CadComputer | null, program: CadProgram | null = null) => ({
  ...(computer
    ? {
        computer_id: computer.id,
        system: computer.platform,
        connector_version: computer.connectorVersion,
        addon_version: computer.addonVersion,
        archicad_language: computer.cadLanguage,
        telemetry: computer.telemetry,
      }
    : {}),
  ...(program ? { archicad_version: program.cadVersion, tapir_version: program.tapirVersion } : {}),
})

export interface CadWhere {
  owner: CadOwner
  computer: CadComputer | null
  program?: CadProgram | null
  timestamp?: Date
  uuid?: string
}

/** A step of a computer is kept only as far as its IT and its office allow (`reportedComputer`); a step without one, such as a download, always. */
export function captureCadStep<S extends CadStep>({ owner, computer, program, timestamp, uuid }: CadWhere, step: S, properties: CadJourney[S]): boolean {
  if (computer && !telemetryAllows(computer.telemetry, signalOf(step, properties))) return false
  return captureServer({
    event: step,
    distinctId: owner.userId,
    organizationId: owner.organizationId,
    properties: { ...properties, ...computerProperties(computer, program) },
    timestamp,
    uuid,
  })
}

export async function noteCadStep<S extends CadStep>(
  owner: CadOwner,
  at: { deviceId: string | null; instanceId?: string | null },
  step: S,
  properties: CadJourney[S]
): Promise<boolean> {
  const place = at.deviceId ? await findComputer(owner, at.deviceId, at.instanceId) : null
  return place ? captureCadStep({ owner, ...place }, step, properties) : false
}
