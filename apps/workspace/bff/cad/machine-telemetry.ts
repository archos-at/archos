/** What an office's IT set for a computer's telemetry (contracts/cad-machine-policy.json): everything, failures only, or nothing beyond the connection. */
export const CAD_TELEMETRY = ['on', 'errors', 'off'] as const
export type CadTelemetry = (typeof CAD_TELEMETRY)[number]

/** `usage`: what a person did and how it went; `failure`: what went wrong, which IT may keep while it stops the rest. */
export type CadSignal = 'usage' | 'failure'

export function telemetryAllows(level: CadTelemetry, signal: CadSignal): boolean {
  return level === 'on' || (level === 'errors' && signal === 'failure')
}
