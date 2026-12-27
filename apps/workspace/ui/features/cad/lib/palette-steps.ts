import type { HostState, HostStatus } from './host'
import { isWaiting, type Station, type WaitingKind } from './station'

export type PaletteProblemKind = Extract<
  WaitingKind,
  'missing' | 'outdated' | 'stopped' | 'locked' | 'unsupported' | 'blocked' | 'trouble'
>

export type PaletteStep =
  | { event: 'cad_palette_opened'; state: HostState }
  | { event: 'cad_palette_signed_out' }
  | { event: 'cad_palette_offline'; because: 'no_network' | 'workspace_unreachable' }
  | { event: 'cad_palette_problem'; kind: PaletteProblemKind; reason: string | null }

const PROBLEM_KINDS: readonly PaletteProblemKind[] = [
  'missing',
  'outdated',
  'stopped',
  'locked',
  'unsupported',
  'blocked',
  'trouble',
]

const REASON_CODE = /^[a-z][a-z0-9_]{0,39}$/

const problemKindOf = (kind: Station['kind']): PaletteProblemKind | null =>
  PROBLEM_KINDS.find((one) => one === kind) ?? null

export const addonReasonOf = (host: HostStatus | null): string | null =>
  host?.state === 'problem' && host.reason && REASON_CODE.test(host.reason) ? host.reason : null

export function paletteStepOf(station: Station, host: HostStatus | null): PaletteStep | null {
  if (station.kind === 'signed-out') return { event: 'cad_palette_signed_out' }
  if (station.kind === 'offline') return { event: 'cad_palette_offline', because: 'no_network' }
  if (station.kind === 'unreachable') return { event: 'cad_palette_offline', because: 'workspace_unreachable' }
  const kind = problemKindOf(station.kind)
  return kind ? { event: 'cad_palette_problem', kind, reason: addonReasonOf(host) } : null
}

export const isPaletteAtWork = (station: Station): boolean => !isWaiting(station)
