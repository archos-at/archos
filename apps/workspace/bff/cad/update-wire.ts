import { z } from 'zod'

export const CAD_UPDATE_PARTS = ['connector', 'installer'] as const
export type CadUpdatePart = (typeof CAD_UPDATE_PARTS)[number]

export const CAD_UPDATE_OUTCOMES = ['staged', 'started', 'installed', 'failed', 'rolled_back', 'withdrawn'] as const
export type CadUpdateOutcome = (typeof CAD_UPDATE_OUTCOMES)[number]

export const CAD_MACHINE_UPDATES = ['automatic', 'notify', 'off'] as const
export type CadMachineUpdates = (typeof CAD_MACHINE_UPDATES)[number]

export const CAD_UPDATE_REASON = /^[a-z][a-z0-9_]{0,39}$/
export const DOTTED_VERSION = /^\d{1,9}(?:\.\d{1,9}){1,3}$/
export const CAD_OUTCOMES_A_SYNC = 20

export const CAD_UPDATE_ACCEPTED = 'update'

export const cadUpdateToldSchema = z.object({
  version: z.string().trim().min(1).max(40),
  part: z.enum(CAD_UPDATE_PARTS),
  outcome: z.enum(CAD_UPDATE_OUTCOMES),
  reason: z.string().regex(CAD_UPDATE_REASON).nullable(),
  at: z.iso.datetime({ offset: true }),
})
export type CadUpdateTold = z.infer<typeof cadUpdateToldSchema>

export const cadSyncUpdateFields = {
  machineUpdates: z.enum(CAD_MACHINE_UPDATES).nullish(),
  updates: z.array(cadUpdateToldSchema).max(CAD_OUTCOMES_A_SYNC).optional(),
  addonVersion: z.string().trim().min(1).max(40).nullish(),
}

export interface CadReleaseEnvelope {
  keyId: string
  payload: string
  signature: string
}

export interface CadUpdateAnswer {
  release: CadReleaseEnvelope | null
  connector: string | null
  installer: string | null
  withdrawn: string[]
}

/** When the office's computers take a new version: as soon as it is out, some days after, or only once the office says yes to it. */
export const CAD_OFFICE_UPDATE_MODES = ['automatic', 'delayed', 'manual'] as const
export type CadOfficeUpdateMode = (typeof CAD_OFFICE_UPDATE_MODES)[number]
export const CAD_UPDATE_DELAY_DAYS = { min: 1, max: 90 } as const
export const CAD_FIRST_COMPUTERS_MAX = 10

const firstSchema = z
  .array(z.uuid())
  .max(CAD_FIRST_COMPUTERS_MAX)
  .optional()
  .describe('Computers that take each new version as soon as it is out, to try it before the others: their `id` from the office computers list.')

export const cadOfficeUpdatesSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('automatic') }),
  z.strictObject({
    mode: z.literal('delayed'),
    delayDays: z
      .number()
      .int()
      .min(CAD_UPDATE_DELAY_DAYS.min)
      .max(CAD_UPDATE_DELAY_DAYS.max)
      .describe(`Days a version must have been out, ${CAD_UPDATE_DELAY_DAYS.min} to ${CAD_UPDATE_DELAY_DAYS.max}.`),
    first: firstSchema,
  }),
  z.strictObject({
    mode: z.literal('manual'),
    approvedVersion: z
      .string()
      .regex(DOTTED_VERSION)
      .nullable()
      .default(null)
      .describe('The newest version the office said yes to, from `newest.version`; computers take it and none later. None: no version yet.'),
    first: firstSchema,
  }),
])
export type CadOfficeUpdates = z.infer<typeof cadOfficeUpdatesSchema>

export function versionRun(connector: string, addon: string | null | undefined): string {
  return addon && DOTTED_VERSION.test(addon) && DOTTED_VERSION.test(connector) && isLaterVersion(connector, addon) ? addon : connector
}

export function isLaterVersion(version: string, than: string): boolean {
  const [first, second] = [version, than].map((one) => one.split('.').map(Number))
  for (let index = 0; index < Math.max(first.length, second.length); index++) {
    const difference = (first[index] ?? 0) - (second[index] ?? 0)
    if (difference !== 0) return difference > 0
  }
  return false
}

export const triesFirst = (choice: CadOfficeUpdates, computerId: string): boolean => choice.mode !== 'automatic' && (choice.first?.includes(computerId) ?? false)

export const choiceFor = (choice: CadOfficeUpdates, computerId: string): CadOfficeUpdates => (triesFirst(choice, computerId) ? { mode: 'automatic' } : choice)

export const officeSaidYesTo = (choice: CadOfficeUpdates, version: string): boolean =>
  choice.mode !== 'manual' || (choice.approvedVersion !== null && !isLaterVersion(version, choice.approvedVersion))

export interface CadOfficeUpdatesStanding {
  choice: CadOfficeUpdates
  set: { chosenAt: string; by: string | null } | null
  /** The newest version there is and when it came out; none without a release. */
  newest: { version: string; publishedAt: string; withdrawn: boolean } | null
}

export const EVERY_COMPUTER = 100

export const cadRolloutSchema = z.strictObject({
  share: z.number().int().min(0).max(EVERY_COMPUTER).describe('The percentage of computers the version goes to, 0 to 100; each computer is always in or out the same way.'),
})

export const cadWithdrawSchema = z.strictObject({
  reason: z.string().trim().min(1).max(500).describe('Why the version is taken back, for the audit log and whoever reads the list.'),
})

export const cadReleaseVersionParams = z.object({
  version: z.string().regex(DOTTED_VERSION).describe('A version of the connector, such as 0.1.0.148, from platform-cad-releases-get.'),
})

export interface CadReleaseVersionView {
  version: string
  share: number | null
  withdrawnAt: string | null
  withdrawnReason: string | null
  updatedByEmail: string | null
  updatedAt: string
}

export interface CadReleasesView {
  /** The release the workspace offers now, as its signature holds; none while unset, unreachable or not genuine. */
  release: { version: string; commit: string; publishedAt: string; files: { kind: string; system: string; file: string; bytes: number }[] } | null
  versions: CadReleaseVersionView[]
}
