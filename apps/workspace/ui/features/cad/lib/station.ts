import type { CadConnectionView, CadDeviceView, CadModelView } from '@/lib/cad/wire'
import type { CadProblem } from './client'
import type { HostStatus } from './host'

export const WAITING_KINDS = [
  'loading',
  'connecting',
  'asking',
  'slow',
  'signed-out',
  'offline',
  'unreachable',
  'other-office',
  'missing',
  'outdated',
  'stopped',
  'locked',
  'unsupported',
  'blocked',
  'trouble',
  'no-model',
  'away',
  'switched-off',
] as const
export type WaitingKind = (typeof WAITING_KINDS)[number]

export interface Waiting {
  kind: WaitingKind
  /** The other office this program is connected to, or the computer that is away. */
  name: string | null
  since?: string | null
}

export type Station =
  | Waiting
  | { kind: 'not-connected' }
  | { kind: 'several'; models: CadModelView[] }
  | { kind: 'unlinked'; model: CadModelView }
  | { kind: 'linked'; model: CadModelView; projectId: string }

export const isWaiting = (station: Station): station is Waiting =>
  (WAITING_KINDS as readonly string[]).includes(station.kind)

export interface Circumstances {
  host: HostStatus | null
  problem: CadProblem | null
  online: boolean
  signedOut: boolean
  office: string | null
  picked: string | null
  patience: Patience
}

export type Patience = 'fresh' | 'waiting' | 'over'

const KIND_OF_REASON: Readonly<Record<string, WaitingKind>> = {
  connector_missing: 'missing',
  missing_tapir: 'missing',
  bridge_failed: 'missing',
  connector_outdated: 'outdated',
  outdated_tapir: 'outdated',
  connector_stopped: 'stopped',
  no_key_store: 'locked',
  unsupported_version: 'unsupported',
  not_answering: 'blocked',
  unresponsive: 'blocked',
}

const kindOf = (reason: string | null | undefined): WaitingKind =>
  (reason && Object.hasOwn(KIND_OF_REASON, reason) && KIND_OF_REASON[reason]) || 'trouble'

const waiting = (kind: WaitingKind, name: string | null = null): Waiting => ({ kind, name })

const plain = (name: string): string =>
  name
    .normalize('NFKC')
    .replace(/\.pl[an]$/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .toLowerCase()

const isOpenHere = (model: CadModelView, openProject: string): boolean =>
  openProject === ''
    ? model.projectKind === 'untitled'
    : model.projectKind !== 'untitled' && plain(model.projectName) === plain(openProject)

/** The models that can be meant: the picked one, else those with the name open in this very program, else all. */
function candidates(models: readonly CadModelView[], { host, picked, patience }: Circumstances): CadModelView[] {
  const pointedAt = models.filter((model) => model.instanceId === picked)
  if (pointedAt.length > 0) return pointedAt
  const open = host?.openProject
  if (open == null) return [...models]
  const here = models.filter((model) => isOpenHere(model, open))
  return here.length > 0 || patience === 'fresh' ? here : [...models]
}

function stationOfModels(models: CadModelView[], sure: boolean): Station | null {
  const [model] = models
  if (!model) return null
  const { linkedProjectId } = model
  if (models.length === 1 && sure)
    return linkedProjectId
      ? { kind: 'linked', model, projectId: linkedProjectId }
      : { kind: 'unlinked', model }
  if (sure && linkedProjectId && models.every((one) => one.linkedProjectId === linkedProjectId))
    return { kind: 'linked', model, projectId: linkedProjectId }
  return { kind: 'several', models }
}

const isElsewhere = (host: HostStatus | null, office: string | null): boolean =>
  host?.state === 'connected' &&
  !!host.organizationName &&
  !!office &&
  plain(host.organizationName) !== plain(office)

export function troubleOf(connection: CadConnectionView, model: CadModelView): Waiting | null {
  const problem = connection.devices
    .filter((device) => device.id === model.deviceId && device.live)
    .flatMap((device) => device.problems)
    .find((one) => one.instanceId?.toLowerCase() === model.instanceId.toLowerCase())
  return problem ? waiting(kindOf(problem.reason)) : null
}

function stationOfDevices(devices: readonly CadDeviceView[], around: Circumstances): Station {
  const { host, patience } = around
  const coming = waiting(patience === 'over' ? 'slow' : 'connecting')
  const live = devices.find((device) => device.live)
  if (live) {
    const [problem] = live.problems
    if (problem) return waiting(kindOf(problem.reason))
    return host?.openProject && patience !== 'over' ? coming : waiting('no-model')
  }
  if (host)
    return host.state === 'connected' && patience === 'over' ? waiting('other-office') : coming
  const [latest] = [...devices].sort((a, b) => (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? ''))
  return latest ? { kind: 'away', name: latest.name, since: latest.lastSeenAt } : { kind: 'not-connected' }
}

export function stationOf(connection: CadConnectionView | null, around: Circumstances): Station {
  const { host, problem, patience } = around
  if (around.signedOut) return waiting('signed-out')
  if (!around.online) return waiting('offline')
  if (problem === 'denied') return waiting('switched-off')
  if (host?.state === 'asking') return waiting('asking')
  if (!connection) {
    if (problem) return waiting('unreachable')
    return waiting(patience === 'over' ? 'slow' : 'loading')
  }
  if (host?.state === 'not-connected') return { kind: 'not-connected' }
  if (isElsewhere(host, around.office)) return waiting('other-office', host?.organizationName ?? null)

  const models = candidates(connection.models, around)
  const open = host?.openProject
  const sure = open == null || models.length !== 1 || models[0].instanceId === around.picked || isOpenHere(models[0], open)
  const station = stationOfModels(models, sure)
  if (station) return station

  if (host?.state === 'starting' || host?.state === 'connecting')
    return waiting(patience === 'over' ? 'slow' : 'connecting')
  if (host?.state === 'problem') return waiting(kindOf(host.reason))
  if (host?.state === 'offline') return waiting('unreachable')
  return stationOfDevices(connection.devices, around)
}

export type Notice =
  | Waiting
  | { kind: 'closed' }
  | { kind: 'several' }
  | { kind: 'not-connected' }
  | { kind: 'unlinked'; model: CadModelView }
  | { kind: 'unshared'; model: CadModelView }
  | { kind: 'copied'; model: CadModelView }
  | { kind: 'elsewhere'; model: CadModelView; projectId: string }

const SAID_BY_THE_PAGE: readonly string[] = ['offline', 'loading', 'connecting']

/** What a person chatting about `projectId` has to know about the model; `wasOpen` when this page has seen it, `toldOfCopying` null until this computer's memory is read, `signInAskedByThePage` while the page's own dialog or band asks to sign in. */
export function noticeOf(
  station: Station,
  connection: CadConnectionView | null,
  {
    projectId,
    inside,
    wasOpen,
    toldOfCopying,
    signInAskedByThePage,
  }: { projectId: string | null; inside: boolean; wasOpen: boolean; toldOfCopying: ReadonlySet<string> | null; signInAskedByThePage: boolean }
): Notice | null {
  const ours = connection?.models.filter((model) => projectId !== null && model.linkedProjectId === projectId) ?? []
  const unasked = connection?.sharesModels ? ours.find((model) => model.shares === null) : undefined
  const untold =
    connection?.sharesModels && toldOfCopying
      ? ours.find((model) => model.shares === true && model.linkedModelId !== null && !toldOfCopying.has(model.linkedModelId))
      : undefined
  const asked: Notice | null = unasked ? { kind: 'unshared', model: unasked } : untold ? { kind: 'copied', model: untold } : null
  if (!inside) {
    if (projectId === null || !connection) return null
    if (!wasOpen) return asked
    if (ours.length === 0) return { kind: 'closed' }
    const troubles = ours.map((model) => troubleOf(connection, model))
    return troubles.every((trouble) => trouble !== null) ? (troubles[0] ?? null) : asked
  }
  switch (station.kind) {
    case 'linked':
      if (station.projectId !== projectId)
        return { kind: 'elsewhere', model: station.model, projectId: station.projectId }
      return (connection ? troubleOf(connection, station.model) : null) ?? asked
    case 'unlinked':
      return { kind: 'unlinked', model: station.model }
    case 'several':
      return ours.length > 0 ? null : { kind: 'several' }
    case 'not-connected':
      return { kind: 'not-connected' }
    case 'signed-out':
      return signInAskedByThePage ? null : station
    default:
      return SAID_BY_THE_PAGE.includes(station.kind) ? null : station
  }
}
