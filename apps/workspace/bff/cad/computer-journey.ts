import 'server-only'
import type { CadCall, CadDevice } from '@/lib/db/schema/cad'
import { noteChangeSettled } from './change-journey'
import { findComputer, recordComputerFacts, reportedComputer } from './computer-facts'
import { sameMachine } from './device-ending'
import { liveSince } from './device-repository'
import { captureCadStep, type CadCallEnd } from './journey'
import type { CadOwner } from './live'
import type { CadTelemetry } from './machine-telemetry'
import type { CadSyncRequest } from './wire'

const ownerOf = (device: CadDevice): CadOwner => ({ organizationId: device.organizationId, userId: device.userId })

export async function noteConnected(device: CadDevice, telemetry: CadTelemetry, before: readonly CadDevice[]): Promise<boolean> {
  const recorded = await recordComputerFacts(device, { telemetry })
  const again = before.some((one) => one.id !== device.id && sameMachine(one, device))
  return captureCadStep({ owner: ownerOf(device), computer: await reportedComputer(recorded) }, 'cad_computer_connected', { again })
}

/** `device` as it stood before this sync: a computer back after a while, or with another connector, is one more in use. */
export async function noteSync(device: CadDevice, report: CadSyncRequest, now: Date): Promise<boolean> {
  const recorded = await recordComputerFacts(device, { telemetry: report.telemetry })
  const connectorChanged = device.connectorVersion !== report.connectorVersion
  const away = !device.lastSeenAt || device.lastSeenAt <= liveSince(now)
  if (!away && !connectorChanged) return false
  const [first] = report.instances
  return captureCadStep(
    {
      owner: ownerOf(device),
      computer: { ...(await reportedComputer(recorded)), connectorVersion: report.connectorVersion },
      program: first ? { cadVersion: first.archicadVersion, tapirVersion: first.tapirVersion } : null,
    },
    'cad_computer_online',
    { connector_changed: connectorChanged }
  )
}

const between = (from: Date | null, to: Date | null): number | null => (from && to ? Math.max(0, to.getTime() - from.getTime()) : null)

export async function noteCallFinished(device: CadDevice, call: CadCall, end: CadCallEnd): Promise<void> {
  const owner = ownerOf(device)
  const place = await findComputer(owner, device.id, call.instanceId)
  if (!place) return
  captureCadStep({ owner, ...place }, 'cad_call_finished', {
    kind: call.kind,
    purpose: call.purpose?.use ?? null,
    outcome: end,
    error_code: call.error?.code ?? null,
    duration_ms: between(call.startedAt, call.finishedAt),
    waited_ms: between(call.createdAt, call.startedAt),
  })
  await noteChangeSettled(owner, call, place)
}
