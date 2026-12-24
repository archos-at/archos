import { z } from 'zod'
import { CAD_TELEMETRY } from './machine-telemetry'
import { CAD_CALL_KINDS, CAD_PROTOCOL } from './wire'

export const CAD_INSTALL_ACTIONS = ['install', 'remove'] as const
export const CAD_INSTALL_OUTCOMES = [
  'done',
  'unsuitable_tapir',
  'archicad_open',
  'no_archicad',
  'newer_installed',
  'bad_address',
  'already_running',
  'no_rights',
  'file_locked',
  'disk_full',
  'damaged',
  'failed',
  'cancelled',
] as const
export type CadInstallOutcome = (typeof CAD_INSTALL_OUTCOMES)[number]

/** Where on the computer a failure happened, besides a call of the workspace. */
export const CAD_FAILURE_PLACES = ['sharing', 'connection', 'start'] as const
export const CAD_FAILURE_DURING = [...CAD_CALL_KINDS, ...CAD_FAILURE_PLACES] as const

export const CAD_REPORT_LIMITS = { installs: 10, failures: 20, count: 1_000_000 } as const

const version = z.string().trim().min(1).max(40)
const moment = z.iso.datetime({ offset: true })

/** A file name and a line, innermost first, at most eight: never a folder, never a message. */
const SOURCE_PLACE = /^[\w.-]{1,80}:\d{1,6}( < [\w.-]{1,80}:\d{1,6}){0,7}$/
const ERROR_KIND = /^[A-Za-z_][\w.]{0,99}$/

export const cadInstallRecordSchema = z.object({
  schema: z.literal(1),
  version,
  action: z.enum(CAD_INSTALL_ACTIONS),
  outcome: z.enum(CAD_INSTALL_OUTCOMES),
  installed: version.nullable(),
  quiet: z.boolean(),
  at: moment,
})
export type CadInstallRecord = z.infer<typeof cadInstallRecordSchema>

export const cadFailureSchema = z
  .object({
    kind: z.string().regex(ERROR_KIND),
    place: z.string().regex(SOURCE_PLACE),
    during: z.enum(CAD_FAILURE_DURING),
    archicadVersion: version.nullable().default(null),
    count: z.number().int().min(1).max(CAD_REPORT_LIMITS.count),
    firstAt: moment,
    lastAt: moment,
  })
  .refine((failure) => Date.parse(failure.firstAt) <= Date.parse(failure.lastAt), 'A failure ends before it begins.')
export type CadFailure = z.infer<typeof cadFailureSchema>

export const cadReportSchema = z.object({
  protocol: z.literal(CAD_PROTOCOL),
  connectorVersion: version,
  telemetry: z.enum(CAD_TELEMETRY),
  addonVersion: version.nullable().default(null),
  archicadLanguage: z
    .string()
    .regex(/^[A-Z]{2,4}$/)
    .nullable()
    .default(null),
  installs: z.array(cadInstallRecordSchema).max(CAD_REPORT_LIMITS.installs).default([]),
  failures: z.array(cadFailureSchema).max(CAD_REPORT_LIMITS.failures).default([]),
})
export type CadReport = z.infer<typeof cadReportSchema>
