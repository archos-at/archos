import type { CadConnectionView, CadDeviceView, CadModelView } from '@/lib/cad/wire'
import type { HostStatus } from './host'

export type Station =
  | { kind: 'connecting' }
  | { kind: 'not-connected' }
  | { kind: 'away'; device: CadDeviceView | null }
  | { kind: 'trouble' }
  | { kind: 'no-model' }
  | { kind: 'unlinked'; model: CadModelView }
  | { kind: 'linked'; model: CadModelView; projectId: string }

export function chooseModel(
  models: readonly CadModelView[],
  host: HostStatus | null
): CadModelView | null {
  return (
    (host?.projectName
      ? models.find((model) => model.projectName === host.projectName)
      : undefined) ??
    models.find((model) => model.linkedProjectId !== null) ??
    models[0] ??
    null
  )
}

export function stationOf(connection: CadConnectionView, host: HostStatus | null): Station {
  if (host?.state === 'not-connected') return { kind: 'not-connected' }
  const model = chooseModel(connection.models, host)
  if (model)
    return model.linkedProjectId
      ? { kind: 'linked', model, projectId: model.linkedProjectId }
      : { kind: 'unlinked', model }
  if (host?.state === 'starting' || host?.state === 'connecting') return { kind: 'connecting' }
  if (host?.state === 'problem') return { kind: 'trouble' }
  if (host?.state === 'offline') return { kind: 'away', device: null }
  if (connection.devices.length === 0)
    return host ? { kind: 'connecting' } : { kind: 'not-connected' }
  const live = connection.devices.find((device) => device.live)
  if (!live) {
    const [latest] = [...connection.devices].sort((a, b) =>
      (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? '')
    )
    return { kind: 'away', device: latest }
  }
  return live.problem ? { kind: 'trouble' } : { kind: 'no-model' }
}
