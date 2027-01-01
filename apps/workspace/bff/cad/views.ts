import { actingReaderIsAgent } from '@/lib/agent-api/acting-session'
import type { CadChange, CadCheck, CadDevice } from '@/lib/db/schema/cad'
import { standsAsRevert } from './change-repository'
import { rowsWritten, titleOf } from './change-title'
import { inverseOf, isOnUndoList, changedAlongAndNotRestored } from './change-undo'
import { liveSince, type LiveModel } from './device-repository'
import { readProblems } from './device-problems'
import { saysMoreThanItsPlan, type CadPicture } from './picture'
import { cautionOf } from './caution-wire'
import { versionRun } from './update-wire'
import type { CadChangeRow, CadChangeState, CadChangeView, CadCheckView, CadDeviceView, CadModelView } from './wire'

export const modelView = ({ instance, ...model }: LiveModel): CadModelView => ({
  deviceId: instance.deviceId,
  instanceId: instance.id,
  deviceName: model.deviceName,
  projectKey: instance.projectKey,
  projectName: instance.projectName,
  projectKind: instance.projectKind,
  cadVersion: instance.cadVersion,
  warning: instance.warning,
  selection: instance.selection,
  highlighted: instance.highlighted,
  linkedProjectId: model.linkedProjectId,
  linkedProjectName: model.linkedProjectName,
  linkedModelId: model.linkedModelId,
  shares: model.shares,
})

export const deviceView = (device: CadDevice, now: Date): CadDeviceView => ({
  id: device.id,
  name: device.name,
  model: device.model,
  platform: device.platform,
  connectorVersion: device.connectorVersion,
  version: device.connectorVersion === null ? null : versionRun(device.connectorVersion, device.addonVersion),
  connectedAt: (device.connectedAt ?? device.createdAt).toISOString(),
  lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
  live: device.lastSeenAt !== null && device.lastSeenAt > liveSince(now),
  problems: readProblems(device.problem),
})

export const isRevertible = (change: CadChange, latestRevert: CadChange | undefined): boolean =>
  change.status === 'applied' &&
  change.revertOf === null &&
  !standsAsRevert(latestRevert) &&
  (isOnUndoList(change) || typeof inverseOf(change) !== 'string')

export const staysOf = (change: CadChange, latestRevert: CadChange | undefined): string[] =>
  latestRevert?.status === 'applied' ? [...change.stays, ...changedAlongAndNotRestored(change, latestRevert)] : change.stays

export function stateOf(change: Pick<CadChange, 'status' | 'supersededBy' | 'dismissedAt' | 'withdrawnAt'>): CadChangeState {
  if (change.status !== 'previewed') return change.status
  if (change.supersededBy) return 'superseded'
  if (change.dismissedAt) return 'dismissed'
  return change.withdrawnAt ? 'withdrawn' : 'previewed'
}

/** An agent reads what the build-ups are made of, what stands out and Archicad's names for what it computed, and leaves the drawings, thousands of points, to the person. */
function withoutDrawings(picture: CadPicture | null, changes: readonly CadChangeRow[]): CadPicture | null {
  if (!picture) return null
  const named = Object.keys(picture.identities ?? {}).length > 0 || changes.some((row) => row.follows)
  return saysMoreThanItsPlan(picture) || named ? { ...picture, plan: null, furtherPlans: undefined, fields: named ? picture.fields : undefined } : null
}

export const changeView = (change: CadChange, latestRevert?: CadChange, waiting: CadChangeView['waiting'] = null): CadChangeView => ({
  id: change.id,
  projectId: change.projectId,
  cadProjectName: change.cadProjectName,
  title: titleOf(change),
  status: stateOf(change),
  changes: change.status === 'applying' ? rowsWritten(change) : change.changes,
  picture: actingReaderIsAgent() ? withoutDrawings(change.picture, change.changes) : change.picture,
  rehearsed: change.rehearsed,
  unrehearsed: change.unrehearsed,
  takeBack: change.takeBack,
  stays: staysOf(change, latestRevert),
  outdatedZones: change.outdatedZones,
  outcome: change.outcome,
  waiting,
  createdAt: change.createdAt.toISOString(),
  finishedAt: change.finishedAt?.toISOString() ?? null,
  reason: change.reason,
  cautions: change.cautions.map(cautionOf),
  leftOut: change.leftOut,
  leftOutByPerson: [...new Set(change.leftOutRows.flatMap((row) => row.guid ?? []))],
  revertible: isRevertible(change, latestRevert),
  revertOf: change.revertOf,
  revertedBy: latestRevert?.status === 'applied' ? latestRevert.id : null,
  supersededBy: change.supersededBy,
})

export function listedChangeView(change: CadChange, latestRevert?: CadChange): Omit<CadChangeView, 'picture'> {
  const { picture: _picture, ...listed } = changeView(change, latestRevert)
  return listed
}

export function checkView(check: CadCheck, models: readonly LiveModel[]): CadCheckView {
  const open = models.find(({ instance }) => instance.projectKey === check.projectKey)?.instance
  const comparable = open?.modelRevision != null && check.modelRevision !== null
  return {
    cadProjectName: check.cadProjectName,
    checkedAt: check.checkedAt.toISOString(),
    changedSince: comparable ? open.modelRevision !== check.modelRevision : null,
    report: check.report,
  }
}
