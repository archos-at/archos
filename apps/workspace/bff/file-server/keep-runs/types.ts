import { z } from 'zod'
import { KEEP_RUN_MAX, SAME_NAME, serverPathSchema, type KeptFile, type KeptStatus } from '@/lib/file-server/wire'
import { defineLifecycle } from '@/shared/lifecycle/define-lifecycle'

export const KEEP_RUN_STATUSES = ['copying', 'copied', 'stopped', 'failed'] as const
export type KeepRunStatus = (typeof KEEP_RUN_STATUSES)[number]

export const KEEP_RUN_LIFECYCLE = defineLifecycle<KeepRunStatus, 'finish' | 'stop' | 'fail' | 'continue'>({
  id: 'file-server-keep-run',
  initial: 'copying',
  states: {
    copying: { on: { finish: 'copied', stop: 'stopped', fail: 'failed' } },
    copied: { on: { continue: 'copying' } },
    stopped: { on: { continue: 'copying' } },
    failed: { on: { continue: 'copying' } },
  },
})

export type SameName = (typeof SAME_NAME)[number]

export interface KeepItem {
  path: string
  documentId?: string
  sameName?: SameName
}

export const STOPPED_BY_PERSON = 'by_person'

const intoFolder = {
  folderId: z.uuid().nullish().describe('The folder of the project the new copies go into, null for its top level. With `folder`, it stands for that folder of the server, and the folders in it are made below. Left out, each goes into the folder that matches its place on the server.'),
  sameName: z.enum(SAME_NAME).optional().describe('Where another file of that name is in the folder: `keep_both` files this one beside it and is what happens unasked, `replace` makes it the next version, `ask` files nothing and answers `name_taken`, for the continuation of the run to settle. What the project holds under a similar name is never replaced by this: `ask` asks, else both stay.'),
}

export const startKeepRunSchema = z
  .object({
    paths: z.array(serverPathSchema).min(1).max(KEEP_RUN_MAX).optional().describe('The files to copy.'),
    folder: serverPathSchema.optional().describe('Instead of `paths`: every file in this folder and below it that is not in the project as it is now.'),
    ...intoFolder,
  })
  .refine(({ paths, folder }) => (paths === undefined) !== (folder === undefined), 'Name either `paths` or one `folder`.')
export type StartKeepRun = z.infer<typeof startKeepRunSchema>

export const continueKeepRunSchema = z.object({
  choices: z
    .array(z.object({ path: serverPathSchema, choice: z.enum(['replace', 'keep_both', 'skip']) }))
    .min(1)
    .max(KEEP_RUN_MAX)
    .optional()
    .describe('What to do with files that are `name_taken`. Left out, the files that were not reached or failed on the way are tried again.'),
})
export type ContinueKeepRun = z.infer<typeof continueKeepRunSchema>

export const keepRunQuery = z.object({ after: z.coerce.number().int().min(0).default(0).describe('How many of the `files` were read already; only those after them are answered.') })
export const keepPlanQuery = z.object({ folder: serverPathSchema.describe('A folder of the office’s server, as files-browse printed it.') })

export interface KeepRunView {
  id: string
  status: KeepRunStatus
  folder: string | null
  folderId?: string | null
  total: number
  done: number
  counts: Record<KeptStatus, number>
  /** Files a continuation tries: never reached, or failed for a reason that passes. */
  left: number
  /** Why it stopped, or what it waits for while it is `copying`. */
  problem: string | null
  startedAt: string
  files: KeptFile[]
}

export interface KeepPlan {
  files: number
  bytes: number
  alreadyThere: number
  /** Files of a kind no project takes, such as a plot log: they stay on the server. */
  notTaken: number
  unopened: number
  complete: boolean
  most: number
}

const LASTING: ReadonlySet<string> = new Set(['too_large', 'FILE_TOO_LARGE', 'empty', 'file_type', 'not_found', 'not_a_file', 'unknown_path', 'refused'])

export const mayPass = ({ status, problem }: KeptFile): boolean => status === 'failed' && !LASTING.has(problem ?? '')

export const isKeepRunWorking = ({ status }: Pick<KeepRunView, 'status'>): boolean => status === 'copying'
