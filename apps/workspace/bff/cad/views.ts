import type { CadChange, CadCheck, CadDevice } from '@/lib/db/schema/cad'
import { liveSince, type LiveModel } from './device-repository'
import { readProblems } from './device-problems'
import type { CadChangeView, CadCheckView, CadDeviceView, CadModelView } from './wire'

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
  linkedProjectId: model.linkedProjectId,
  linkedProjectName: model.linkedProjectName,
})

export const deviceView = (device: CadDevice, now: Date): CadDeviceView => ({
  id: device.id,
  name: device.name,
  platform: device.platform,
  connectorVersion: device.connectorVersion,
  connectedAt: (device.connectedAt ?? device.createdAt).toISOString(),
  lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
  live: device.lastSeenAt !== null && device.lastSeenAt > liveSince(now),
  problems: readProblems(device.problem),
})

export const changeView = (change: CadChange): CadChangeView => ({
  id: change.id,
  projectId: change.projectId,
  cadProjectName: change.cadProjectName,
  title: change.title,
  status: change.status,
  changes: change.changes,
  outcome: change.outcome,
  createdAt: change.createdAt.toISOString(),
  finishedAt: change.finishedAt?.toISOString() ?? null,
})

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
