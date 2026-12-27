import { z } from 'zod'
import type { TaskBrief } from '@/lib/tasks/brief'
import type { GroundingGuideline } from '@/lib/tasks/grounding'

const TEMPLATE_SOURCES = ['builtin', 'office'] as const
export type TemplateSource = (typeof TEMPLATE_SOURCES)[number]

export const TEMPLATE_CATEGORIES = ['compare', 'check', 'plan-status', 'submission', 'report'] as const
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number]

const TEMPLATE_GUIDELINE_NEEDS = ['none', 'optional', 'required'] as const
export type TemplateGuidelineNeed = (typeof TEMPLATE_GUIDELINE_NEEDS)[number]

const TEMPLATE_CADENCES = ['manual', 'once', 'recurring', 'new-files'] as const
export type TemplateCadence = (typeof TEMPLATE_CADENCES)[number]

export interface TemplateGroundingSlot {
  minDocuments: number
  guideline: TemplateGuidelineNeed
  guidelines: GroundingGuideline[]
}

export interface TaskTemplateView {
  id: string
  source: TemplateSource
  name: string
  description: string | null
  category: TemplateCategory
  skillName: string | null
  prompt: string
  grounding: TemplateGroundingSlot
  brief?: TaskBrief | null
  cadence: TemplateCadence
  scheduleCron: string | null
  createdByName: string | null
  createdAt: string | null
  canEdit: boolean
  usedBy: number
}

export interface TaskTemplatePage {
  templates: TaskTemplateView[]
  nextCursor: string | null
}

export const TEMPLATE_PAGE_MAX_LIMIT = 200

export const templateListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(TEMPLATE_PAGE_MAX_LIMIT).default(TEMPLATE_PAGE_MAX_LIMIT),
  cursor: z.string().regex(/^\d{1,6}$/).optional(),
})
export type TemplateListQuery = z.infer<typeof templateListQuerySchema>

const MAX_TEMPLATE_DESCRIPTION = 400

export const saveAsTemplateSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(MAX_TEMPLATE_DESCRIPTION).nullish(),
    category: z.enum(TEMPLATE_CATEGORIES).optional(),
  })
  .strict()

export type SaveAsTemplateInput = z.infer<typeof saveAsTemplateSchema>

export const MAX_TEMPLATE_PROMPT = 8000

export const editTemplateSchema = saveAsTemplateSchema
  .extend({ prompt: z.string().trim().min(1).max(MAX_TEMPLATE_PROMPT).optional() })
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    'Nothing to change.',
  )

export type EditTemplateInput = z.infer<typeof editTemplateSchema>
