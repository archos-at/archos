import { z } from 'zod'
import { machineIdSchema } from '../config/machine.ts'

export const PROTOCOL = 1
export const LIMITS = { waitSeconds: 25, liveSeconds: 60, callsAtOnce: 8, resultBytes: 8_000_000 } as const

export const ERROR_CODES = ['not_found', 'refused', 'invalid', 'exists', 'unreachable', 'timeout', 'internal'] as const
export const NOT_CONNECTED = 'FILE_SERVER_NOT_CONNECTED'

export type Platform = 'windows' | 'macos' | 'linux'
export const platformOf = (platform: NodeJS.Platform): Platform => (platform === 'win32' ? 'windows' : platform === 'darwin' ? 'macos' : 'linux')

const offeredFolderSchema = z.object({ name: z.string(), saves: z.boolean() })
const count = z.number().int().min(0)
export const readingSchema = z.object({ files: count, read: count, withoutText: count, waiting: count })
export type Reading = z.infer<typeof readingSchema>

export const connectRequestSchema = z.object({
  protocol: z.literal(PROTOCOL),
  code: z.string(),
  machine: machineIdSchema,
  name: z.string().min(1).max(120),
  platform: z.enum(['windows', 'macos', 'linux']),
  version: z.string(),
  folders: z.array(offeredFolderSchema),
})
/** A person decides by this name, so nothing in it may hide or turn round what stands beside it. */
const officeName = z.string().transform((name) => name.replace(/\p{C}/gu, '').trim())
export const officeResponseSchema = z.object({ organizationName: officeName.refine((name) => name !== '') })
export const connectResponseSchema = z.object({ token: z.string().min(20), organizationName: officeName.nullable() })

export const syncFolderSchema = offeredFolderSchema.extend({ problem: z.string().max(80).nullable() })
export const UPDATE_STATES = ['coming', 'stuck', 'failed', 'by_hand'] as const
export const reportedUpdateSchema = z.object({ version: z.string(), state: z.enum(UPDATE_STATES), problem: z.string().max(80).nullable(), host: z.string().max(255).nullable() })
export type ReportedUpdate = z.infer<typeof reportedUpdateSchema>
export const syncRequestSchema = z.object({
  protocol: z.literal(PROTOCOL),
  version: z.string(),
  waitSeconds: z.number().min(0).max(LIMITS.waitSeconds),
  free: z.number().int().min(0).max(LIMITS.callsAtOnce),
  workingOn: z.array(z.string()),
  folders: z.array(syncFolderSchema),
  reading: readingSchema.nullable(),
  update: reportedUpdateSchema.nullable(),
})
export type SyncRequest = z.infer<typeof syncRequestSchema>

export const callSchema = z.object({
  id: z.string().regex(/^[0-9a-f-]{8,64}$/i),
  name: z.string(),
  arguments: z.record(z.string(), z.unknown()),
  deadlineAt: z.string().refine((moment) => Number.isFinite(Date.parse(moment)), 'not a moment'),
})
export type Call = z.infer<typeof callSchema>
export const syncResponseSchema = z.object({ calls: z.array(callSchema), abandoned: z.array(z.string()).default([]), update: z.unknown().optional() })
export type SyncResponse = z.infer<typeof syncResponseSchema>

export const outcomeSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('completed'), result: z.record(z.string(), z.unknown()) }),
  z.object({ outcome: z.literal('failed'), error: z.object({ code: z.enum(ERROR_CODES), message: z.string().max(2000) }) }),
])
export type Outcome = z.infer<typeof outcomeSchema>

/** 100 bits in Crockford's base32, however somebody typed it. Null when it cannot be a code. */
export function readableCode(typed: string): string | null {
  const letters = typed.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0')
  return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(letters) ? (letters.match(/.{5}/g) ?? []).join('-') : null
}
