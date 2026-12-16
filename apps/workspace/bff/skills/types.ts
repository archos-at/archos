import { z } from 'zod'
import {
  isSelectableCardType,
  parsePreferredCardTypes,
} from '@/features/skills/lib/card-catalog'
import { SKILL_SCOPES, type SkillOrigin } from '@/lib/db/schema/jobs'
import { PLATFORM_SKILL_DELIVERIES } from '@/lib/db/schema/platform-skills'
import { readMetadata } from './legacy-names'

export const MAX_SKILL_NAME_LENGTH = 64
export const MAX_SKILL_DESCRIPTION_LENGTH = 1024
export const MAX_SKILL_BODY_LENGTH = 32000

export const METADATA_AGENTS = 'agents'

export const METADATA_CARDS = 'cards'

export const METADATA_HIDDEN = 'hidden'

const HIDDEN_TRUE: ReadonlySet<string> = new Set(['true', '1', 'yes'])

export function isHiddenSkill(metadata: Record<string, string>): boolean {
  return HIDDEN_TRUE.has((readMetadata(metadata, METADATA_HIDDEN) ?? '').trim().toLowerCase())
}

export const METADATA_AUTO_INVOKE = 'auto-invoke'

export const KNOWN_SKILL_AGENTS = ['researcher', 'deep_researcher'] as const
export type KnownSkillAgent = (typeof KNOWN_SKILL_AGENTS)[number]

export const CHAT_SKILL_AGENT: KnownSkillAgent = 'researcher'

const SKILL_AGENT_ALIASES: Record<string, KnownSkillAgent> = {
  shallow_researcher: 'researcher',
}

export function canonicalSkillAgent(name: string): string {
  return SKILL_AGENT_ALIASES[name] ?? name
}

export function preferredCardsOf(metadata: Record<string, string>): string[] {
  return parsePreferredCardTypes(readMetadata(metadata, METADATA_CARDS))
}

export interface SkillSnapshot {
  name: string
  description: string
  body: string
  metadata: Record<string, string>
  origin: SkillOrigin | 'platform'
}

export function snapshotOf(skill: SkillSnapshot): SkillSnapshot {
  return {
    name: skill.name,
    description: skill.description,
    body: skill.body,
    metadata: { ...skill.metadata },
    origin: skill.origin,
  }
}

export const NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

export const XML_TAG_PATTERN = /<[^>]+>/

export const skillNameSchema = z
  .string()
  .trim()
  .min(1, 'A skill name is required.')
  .max(MAX_SKILL_NAME_LENGTH, `Skill names are at most ${MAX_SKILL_NAME_LENGTH} characters.`)
  .regex(
    NAME_PATTERN,
    'Skill names must be lowercase a-z/0-9 separated by single hyphens (no leading, trailing or consecutive hyphens).'
  )
  .refine((name) => !XML_TAG_PATTERN.test(name), 'Skill names must not contain XML tags.')

const descriptionSchema = z
  .string()
  .trim()
  .min(1, 'A skill description is required.')
  .max(
    MAX_SKILL_DESCRIPTION_LENGTH,
    `Skill descriptions are at most ${MAX_SKILL_DESCRIPTION_LENGTH} characters.`
  )
  .refine(
    (description) => !XML_TAG_PATTERN.test(description),
    'Skill descriptions must not contain XML tags.'
  )

const bodySchema = z
  .string()
  .min(1, 'The skill body is required.')
  .max(MAX_SKILL_BODY_LENGTH, `Skill bodies are at most ${MAX_SKILL_BODY_LENGTH} characters.`)

export const skillMetadataSchema = z
  .record(z.string(), z.string())
  .refine(
    (metadata) => Object.keys(metadata).length <= 64,
    'A skill may carry at most 64 metadata keys.'
  )
  .superRefine((metadata, ctx) => {
    const raw = readMetadata(metadata, METADATA_CARDS)
    if (raw === undefined) return
    const unknown = raw
      .split(',')
      .map((part) => part.trim())
      .filter((type) => type !== '' && !isSelectableCardType(type))
    if (unknown.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [METADATA_CARDS],
        message: `Unknown card type(s) in ${METADATA_CARDS}: ${unknown.join(', ')}.`,
      })
    }
  })

export const categoryIdSchema = z.string().trim().guid('A skill category id must be a UUID.')

export const skillScopeSchema = z
  .enum(SKILL_SCOPES)
  .describe('Who holds it: `user`, `organization` or `project` (with `projectId`).')

const projectIdSchema = z.string().trim().guid('A project id must be a UUID.')

export const skillReachQuerySchema = z.object({
  projectId: projectIdSchema
    .optional()
    .describe('A project you are in; its skills join in and win by name.'),
})
export type SkillReachQuery = z.infer<typeof skillReachQuerySchema>

export const MAX_SKILL_FILE_PATH_LENGTH = 300

export const skillReadQuerySchema = skillReachQuerySchema.extend({
  file: z
    .string()
    .trim()
    .min(1)
    .max(MAX_SKILL_FILE_PATH_LENGTH)
    .optional()
    .describe('One of the skill’s `files` (`SKILL.md`, `scripts/…`, `references/…`): answers that file, as `text` or `base64`, instead of the skill.'),
})

export const createSkillSchema = z.object({
  scope: skillScopeSchema.default('organization'),
  projectId: projectIdSchema.optional().describe('The project a `project` skill belongs to.'),
  name: skillNameSchema,
  description: descriptionSchema,
  body: bodySchema,
  metadata: skillMetadataSchema.optional(),
  enabled: z.boolean().optional(),
  clonedFrom: z.string().trim().min(1).max(MAX_SKILL_NAME_LENGTH).optional(),
  categoryId: categoryIdSchema.optional(),
})
export type CreateSkillInput = z.input<typeof createSkillSchema>

export const patchSkillSchema = z.object({
  name: skillNameSchema.optional(),
  description: descriptionSchema.optional(),
  body: bodySchema.optional(),
  metadata: skillMetadataSchema.optional(),
  enabled: z.boolean().optional(),
  categoryId: categoryIdSchema.nullable().optional(),
})

export type PatchSkillInput = z.infer<typeof patchSkillSchema>

export const MAX_CATEGORY_NAME_LENGTH = 60
export const MAX_CATEGORY_DESCRIPTION_LENGTH = 500

export const sortOrderSchema = z.number().int().min(-2147483648).max(2147483647)

export const categoryNameSchema = z
  .string()
  .trim()
  .min(1, 'A category name is required.')
  .max(MAX_CATEGORY_NAME_LENGTH, `Category names are at most ${MAX_CATEGORY_NAME_LENGTH} characters.`)
  .refine((name) => !XML_TAG_PATTERN.test(name), 'Category names must not contain XML tags.')

const categoryDescriptionSchema = z
  .string()
  .trim()
  .max(
    MAX_CATEGORY_DESCRIPTION_LENGTH,
    `Category descriptions are at most ${MAX_CATEGORY_DESCRIPTION_LENGTH} characters.`
  )

export const createCategorySchema = z.object({
  name: categoryNameSchema,
  description: categoryDescriptionSchema.optional(),
  sortOrder: sortOrderSchema.optional(),
})

export type CreateCategoryInput = z.infer<typeof createCategorySchema>

export const patchCategorySchema = z.object({
  name: categoryNameSchema.optional(),
  description: categoryDescriptionSchema.nullable().optional(),
  sortOrder: sortOrderSchema.optional(),
})

export type PatchCategoryInput = z.infer<typeof patchCategorySchema>

export type SkillCategoryListItem = {
  id: string
  name: string
  description: string | null
  slug: string | null
  sortOrder: number
  scope: 'platform' | 'org'
}

export const curatedSkillActivationSchema = z.object({
  enabled: z.boolean(),
})

export type CuratedSkillActivationInput = z.infer<typeof curatedSkillActivationSchema>

export const platformSkillDeliverySchema = z
  .enum(PLATFORM_SKILL_DELIVERIES)
  .describe('`offer`: each office switches it on. `always`: every agent of every office has it; set only in the console.')

export const createPlatformSkillSchema = z.object({
  name: skillNameSchema,
  description: descriptionSchema,
  body: bodySchema,
  metadata: skillMetadataSchema.optional(),
  published: z.boolean().optional(),
  delivery: platformSkillDeliverySchema.optional(),
  categoryId: categoryIdSchema.optional(),
})

export type CreatePlatformSkillInput = z.infer<typeof createPlatformSkillSchema>

const skillRevisionSchema = z
  .string()
  .max(64)
  .describe('The `revision` of the skill as you read it (platform-skill-get); a write against another revision is refused.')

export const patchPlatformSkillSchema = createPlatformSkillSchema
  .partial()
  .extend({ categoryId: categoryIdSchema.nullable().optional(), revision: skillRevisionSchema.optional() })

export type PatchPlatformSkillInput = z.infer<typeof patchPlatformSkillSchema>

export const MAX_SKILL_FILE_BYTES = 256 * 1024
export const MAX_SKILL_FOLDER_BYTES = 2 * 1024 * 1024
export const MAX_SKILL_FILES = 64
const MAX_SKILL_PATH_LENGTH = 512
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

const base64Schema = (maxBytes: number) =>
  z
    .string()
    .max(Math.ceil(maxBytes / 3) * 4)
    .regex(BASE64, 'Standard base64, without line breaks.')

export const skillFileInputSchema = z
  .object({
    path: z
      .string()
      .min(1)
      .max(MAX_SKILL_PATH_LENGTH)
      .describe('The path inside the skill folder: `SKILL.md`, `references/…`, `scripts/…`, `assets/…`, `LICENSE*`, `NOTICE*`.'),
    text: z.string().max(MAX_SKILL_FILE_BYTES).optional().describe('The content of a text file.'),
    base64: base64Schema(MAX_SKILL_FILE_BYTES).optional().describe('The content of a binary file, base64.'),
  })
  .refine((file) => (file.text === undefined) !== (file.base64 === undefined), 'Give a file either `text` or `base64`.')

export type SkillFileInput = z.infer<typeof skillFileInputSchema>

export const putPlatformSkillFilesSchema = z.object({
  revision: skillRevisionSchema,
  files: z
    .array(skillFileInputSchema)
    .min(1)
    .max(MAX_SKILL_FILES)
    .describe('Every file of the skill, SKILL.md included: the folder is replaced whole, so a file left out is deleted.'),
})

export type PutPlatformSkillFilesInput = z.infer<typeof putPlatformSkillFilesSchema>

export const importPlatformSkillSchema = z.object({
  zipBase64: base64Schema(2 * MAX_SKILL_FOLDER_BYTES)
    .min(1)
    .describe('A zip of one skill folder (or of SKILL.md and its folders at the root), base64.'),
  replace: z
    .boolean()
    .optional()
    .describe('Replace the files of the platform skill of the same name, keeping whether it is published and its delivery.'),
  revision: skillRevisionSchema.optional(),
})

export type ImportPlatformSkillInput = z.infer<typeof importPlatformSkillSchema>

export const resolveQuerySchema = z.object({
  organization_id: z.string().trim().min(1).optional(),
  project_id: z.string().trim().guid().optional(),
  user_id: z.string().trim().min(1).optional(),
  agent: z.string().trim().min(1).optional(),
})

export type ResolveQuery = z.infer<typeof resolveQuerySchema>

export const reviewSkillSchema = z.object({
  name: z.string().max(MAX_SKILL_NAME_LENGTH).default(''),
  description: z.string().max(MAX_SKILL_DESCRIPTION_LENGTH).default(''),
  body: z.string().max(MAX_SKILL_BODY_LENGTH).default(''),
})

export const SKILL_SEARCH_MAX = 100

export const MAX_SKILL_SEARCH_QUERY_LENGTH = 200

export const skillSearchQuerySchema = z.object({
  query: z
    .string()
    .max(MAX_SKILL_SEARCH_QUERY_LENGTH)
    .default('')
    .describe('Plain words for the task at hand, German or English; empty lists every skill.'),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(SKILL_SEARCH_MAX)
    .default(10)
    .describe(`Most hits (default 10, most ${SKILL_SEARCH_MAX}).`),
  projectId: skillReachQuerySchema.shape.projectId,
})

export type SkillSearchQuery = z.infer<typeof skillSearchQuerySchema>
