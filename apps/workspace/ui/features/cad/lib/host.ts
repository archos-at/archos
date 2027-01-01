import { z } from 'zod'
import { CAD_TELEMETRY, type CadTelemetry } from '@/lib/cad/machine-telemetry'

export const HOST_STATES = [
  'starting',
  'not-connected',
  'connecting',
  'asking',
  'connected',
  'offline',
  'problem',
] as const
export type HostState = (typeof HOST_STATES)[number]

export const SIGN_IN_REASONS = ['code_refused', 'sign_in_unreachable', 'no_key_store'] as const
export type SignInReason = (typeof SIGN_IN_REASONS)[number]

const hostStatusSchema = z.object({
  state: z.enum(HOST_STATES),
  organizationName: z.string().nullish(),
  openProject: z.string().nullish(),
  reason: z.string().nullish(),
  telemetry: z.string().nullish(),
})

export interface HostStatus {
  state: HostState
  organizationName: string | null
  /** The project open in this very program: empty for one never saved, null from an add-on that does not say. */
  openProject: string | null
  reason: string | null
  /** What the computer's IT set, null from an add-on or a connector that does not say. */
  telemetry: CadTelemetry | null
}

export interface CadHostBridge {
  getStatus(): Promise<string>
  connect(code: string): Promise<unknown>
  openInBrowser(path: string): Promise<unknown>
}

declare global {
  interface Window {
    CadHost?: CadHostBridge
  }
}

const telemetryOf = (said: string | null | undefined): CadTelemetry | null =>
  CAD_TELEMETRY.find((level) => level === said) ?? null

export function readHostStatus(line: unknown): HostStatus | null {
  if (typeof line !== 'string') return null
  try {
    const parsed = hostStatusSchema.safeParse(JSON.parse(line))
    if (!parsed.success) return null
    const { state, organizationName = null, openProject = null, reason = null, telemetry } = parsed.data
    return { state, organizationName, openProject, reason, telemetry: telemetryOf(telemetry) }
  } catch {
    return null
  }
}

export const signInReasonOf = (status: HostStatus | null): SignInReason | null =>
  status?.state === 'problem' ? null : (SIGN_IN_REASONS.find((reason) => reason === status?.reason) ?? null)

/** The bridge takes a path of the workspace's own origin, never another address. */
export function openOutside(path: string): void {
  if (!path.startsWith('/') || path.startsWith('//')) return
  const host = window.CadHost
  if (host) void host.openInBrowser(path).catch(() => undefined)
  else window.open(path, '_blank', 'noopener')
}
