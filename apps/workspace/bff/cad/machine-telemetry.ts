import { z } from 'zod'

/** How much a computer reports, as its IT set it (contracts/cad-machine-policy.json) and its office chose: everything, failures only, or nothing beyond the connection. */
export const CAD_TELEMETRY = ['on', 'errors', 'off'] as const
export type CadTelemetry = (typeof CAD_TELEMETRY)[number]

/** `usage`: what a person did and how it went; `failure`: what went wrong, which IT may keep while it stops the rest. */
export type CadSignal = 'usage' | 'failure'

export function telemetryAllows(level: CadTelemetry, signal: CadSignal): boolean {
  return level === 'on' || (level === 'errors' && signal === 'failure')
}

const REACH: Record<CadTelemetry, number> = { off: 0, errors: 1, on: 2 }

/** The office chooses for all its computers and IT for each one; the one that keeps less wins. */
export const stricterTelemetry = (first: CadTelemetry, ...others: CadTelemetry[]): CadTelemetry =>
  others.reduce((kept, level) => (REACH[level] < REACH[kept] ? level : kept), first)

export const cadOfficeReportsSchema = z.strictObject({
  level: z
    .enum(CAD_TELEMETRY)
    .describe('What every computer of the office reports: `on` how the connection is used and what went wrong, `errors` only what went wrong, `off` nothing beyond the connection. A computer whose IT chose less reports less.'),
})
export type CadOfficeReports = z.infer<typeof cadOfficeReportsSchema>

export interface CadOfficeReportsStanding {
  level: CadTelemetry
  set: { chosenAt: string; by: string | null } | null
}
