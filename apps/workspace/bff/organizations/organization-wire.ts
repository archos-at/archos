import { z } from 'zod'
import { locales } from '@/i18n/config'
import { calendarDaySchema } from '@/lib/calendar-day'
import { DELETED_FOLDER_CONTENT_POLICIES } from '@/lib/authz/folder-access-rule'
import { budgetLimitSchema } from '@/lib/budgets/platform-contract'
import { ACCESS_LOG_MAX_LIMIT, DOWNLOAD_LOG_KINDS, DOWNLOAD_LOG_SOURCES } from '@/lib/download-log/kinds'
import { AGENT_GROUP_IDS, MODEL_ID_PATTERN } from '@/lib/model-config/agent-groups'
import { ORG_INSTRUCTIONS_MAX_CHARS } from '@/lib/org-instructions/constants'
import { CHAT_EFFORT_SETTING, CHAT_EFFORTS, isChatEffort } from '@/lib/reasoning-settings/catalog'
import { PRODUCT_NAME } from '@/lib/brand'
import { homeCountrySchema } from './home-country'

export const webSearchPutSchema = z.object({
  enabled: z.boolean().describe('true lets ' + PRODUCT_NAME + ' search the web for this organization; false keeps every answer inside it.'),
})

export const budgetPutSchema = z.object({
  scope: z.enum(['organization', 'member', 'project']),
  subjectId: z.string().min(1).max(120).nullable().optional(),
  dailyLimit: budgetLimitSchema,
  monthlyLimit: budgetLimitSchema,
  note: z.string().trim().max(500).nullable().optional(),
})

export const budgetDeleteSchema = z.object({
  scope: z.enum(['member', 'project']),
  subjectId: z.string().min(1).max(120),
})

export const usageQuerySchema = z.object({
  userId: z.string().optional(),
  projectId: z.string().optional(),
})

export const modelSharingSchema = z.object({ on: z.boolean() })

/** Who set the office's switch for copying CAD models and when: never set, set before that was kept, or kept. */
export type ModelSharingChoice = { kind: 'default' } | { kind: 'unrecorded' } | { kind: 'recorded'; at: string; by: string | null }

export interface ModelSharingStanding {
  on: boolean
  choice: ModelSharingChoice
}

export const confidentialReleaseSchema = z.object({
  forbidden: z.boolean(),
})

export const deletedFolderContentSchema = z.object({
  policy: z.enum(DELETED_FOLDER_CONTENT_POLICIES),
})

export const downloadLogQuerySchema = z.object({
  userId: z.string().min(1).max(128).optional(),
  document: z.string().trim().min(1).max(200).optional(),
  kind: z.enum(DOWNLOAD_LOG_KINDS).optional(),
  source: z.enum(DOWNLOAD_LOG_SOURCES).optional().describe('`server`: only files outside the workspace, on a connected computer of the office.'),
  from: calendarDaySchema.optional(),
  to: calendarDaySchema.optional(),
  cursor: z.string().min(1).max(500).optional(),
  limit: z.coerce.number().int().min(1).max(ACCESS_LOG_MAX_LIMIT).optional(),
})

export const downloadLogRetentionSchema = z.object({ days: z.number().int() })

export const orgInstructionsSchema = z.object({
  instructions: z
    .string()
    .max(
      ORG_INSTRUCTIONS_MAX_CHARS,
      `Instructions are at most ${ORG_INSTRUCTIONS_MAX_CHARS} characters.`,
    ),
})

export const modelSearchQuerySchema = z.object({
  group: z.string().default(''),
  q: z.string().default(''),
})

export const modelConfigPutSchema = z.object({
  overrides: z.partialRecord(
    z.enum(AGENT_GROUP_IDS as [string, ...string[]]),
    z.object({ model: z.string().regex(MODEL_ID_PATTERN, 'not a plausible model id') }),
  ),
  comment: z.string().trim().max(500).nullable().optional(),
})

export const zdrPutSchema = z.object({ enabled: z.boolean() })

export const orgSettingsPutSchema = z.object({
  displayName: z.string().trim().max(200).nullable().optional(),
  homeCountry: homeCountrySchema
    .optional()
    .describe("The office's own country (ISO-2), stated once when nobody has; never a project's jurisdiction. A different value later is refused (409)."),
  defaultLocale: z.enum(locales).nullable().optional(),
  settings: z
    .record(z.string(), z.unknown())
    .refine((bag) => !(CHAT_EFFORT_SETTING in bag) || isChatEffort(bag[CHAT_EFFORT_SETTING]), {
      message: `${CHAT_EFFORT_SETTING} must be one of: ${CHAT_EFFORTS.join(', ')}`,
      path: [CHAT_EFFORT_SETTING],
    })
    .optional(),
})

export const usageNoticeQuerySchema = z.object({
  projectId: z.string().max(120).optional(),
})
