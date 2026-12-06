import { z } from 'zod'
import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'
import { BIN_ENTRY_RUN_MAX } from '@/lib/projects/folder-bin-wire'

export { BIN_ENTRY_RUN_MAX }

export const BIN_ENTRY_RUN_KINDS = ['restore', 'purge'] as const
export type BinEntryRunKind = (typeof BIN_ENTRY_RUN_KINDS)[number]

export const BIN_ENTRY_RUN_STATUSES = ['running', 'done', 'failed'] as const
export type BinEntryRunStatus = (typeof BIN_ENTRY_RUN_STATUSES)[number]

export const BIN_ENTRY_REFUSALS = ['forbidden', 'legal_hold', 'name_taken', 'gone', 'failed'] as const
export type BinEntryRefusalReason = (typeof BIN_ENTRY_REFUSALS)[number]

export interface BinEntryRefusal {
  folderId: string
  reason: BinEntryRefusalReason
}

export const BIN_ENTRY_RUN_SCOPES = ['project', 'office_shelf', 'personal'] as const
export type BinEntryRunScope = (typeof BIN_ENTRY_RUN_SCOPES)[number]

export const BIN_ENTRY_RUN_LIFECYCLE = defineLifecycle<BinEntryRunStatus, 'finish' | 'fail'>({
  id: 'bin-entry-run',
  initial: 'running',
  states: {
    running: { on: { finish: 'done', fail: 'failed' } },
    done: { type: 'final' },
    failed: { type: 'final' },
  },
})

export const startBinEntryRunSchema = z
  .object({
    scope: z.enum(BIN_ENTRY_RUN_SCOPES),
    projectId: z.guid().optional(),
    kind: z.enum(BIN_ENTRY_RUN_KINDS),
    folderIds: z.array(z.guid()).max(BIN_ENTRY_RUN_MAX).optional(),
  })
  .refine((input) => (input.scope === 'project') === Boolean(input.projectId), {
    message: 'A project bin needs its projectId; another shelf takes none.',
  })
  .refine((input) => input.kind === 'purge' || (input.folderIds?.length ?? 0) > 0, {
    message: 'Name at least one entry to restore.',
  })
export type StartBinEntryRun = z.input<typeof startBinEntryRunSchema>

export const binEntryRunParamsSchema = z.object({ runId: z.guid() })

const refusalSchema = z.object({ folderId: z.string(), reason: z.enum(BIN_ENTRY_REFUSALS) })

export const binEntryRunSchema = z.object({
  id: z.string(),
  kind: z.enum(BIN_ENTRY_RUN_KINDS),
  status: z.enum(BIN_ENTRY_RUN_STATUSES),
  total: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  completed: z.array(z.string()),
  refused: z.array(refusalSchema),
})
export type BinEntryRunView = z.infer<typeof binEntryRunSchema>

export function isBinEntryRunWorking(run: Pick<BinEntryRunView, 'status'>): boolean {
  return run.status === 'running'
}
