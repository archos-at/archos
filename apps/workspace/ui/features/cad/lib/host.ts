import { z } from 'zod'

export const HOST_STATES = [
  'starting',
  'not-connected',
  'connecting',
  'connected',
  'offline',
  'problem',
] as const
export type HostState = (typeof HOST_STATES)[number]

const hostStatusSchema = z.object({
  state: z.enum(HOST_STATES),
  personName: z.string().nullish(),
  organizationName: z.string().nullish(),
  projectName: z.string().nullish(),
})

export interface HostStatus {
  state: HostState
  projectName: string | null
}

export interface CadHostBridge {
  getStatus(): Promise<string>
  connect(code: string): Promise<unknown>
  disconnect(): Promise<unknown>
  openInBrowser(path: string): Promise<unknown>
}

declare global {
  interface Window {
    CadHost?: CadHostBridge
  }
}

export function readHostStatus(line: unknown): HostStatus | null {
  if (typeof line !== 'string') return null
  try {
    const parsed = hostStatusSchema.safeParse(JSON.parse(line))
    return parsed.success
      ? { state: parsed.data.state, projectName: parsed.data.projectName ?? null }
      : null
  } catch {
    return null
  }
}

/** The bridge takes a path of the workspace's own origin, never another address. */
export function openOutside(path: string): void {
  if (!path.startsWith('/') || path.startsWith('//')) return
  const host = window.CadHost
  if (host) void host.openInBrowser(path).catch(() => undefined)
  else window.open(path, '_blank', 'noopener')
}
