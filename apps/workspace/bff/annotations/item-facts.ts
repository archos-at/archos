import { z } from 'zod'

export const PERSON_KINDS = ['hint', 'question', 'defect'] as const
export const ANNOTATION_KINDS = [...PERSON_KINDS, 'change'] as const
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number]
export type PersonKind = (typeof PERSON_KINDS)[number]

export const DONE_HOWS = ['changed', 'no_change'] as const
export type DoneHow = (typeof DONE_HOWS)[number]

export const CHANGE_GUARDS = ['level', 'dimension', 'fire_rating'] as const
export type ChangeGuard = (typeof CHANGE_GUARDS)[number]

export const CHANGE_KINDS = ['value', 'moved', 'drawing'] as const
export type ChangeItemKind = (typeof CHANGE_KINDS)[number]

const shareSchema = z.number().min(0).max(1)

export const changeFactsSchema = z.object({
  revision: z.number().int().min(1).nullable(),
  guard: z.enum(CHANGE_GUARDS).nullable(),
  kind: z.enum(CHANGE_KINDS).nullable().optional(),
  area: z.string().trim().min(1).max(60).nullable(),
  before: z.string().trim().min(1).max(120).nullable(),
  after: z.string().trim().min(1).max(120).nullable(),
  beforeBox: z.object({ x: shareSchema, y: shareSchema, w: shareSchema, h: shareSchema }).nullable().optional(),
})
export type ChangeFacts = z.infer<typeof changeFactsSchema>

/** Who outside the office may see an item: every guest of the review. A guest id names one. */
export const SHARED_WITH_ALL = '*'

/** What a round adds to an item's view: its title, who sees it, the drafter's done, a change's facts and who noted it. */
export const itemFactsViewFields = {
  title: z.string().nullable().optional(),
  sharedWith: z.array(z.string()).optional(),
  doneBy: z.string().nullable().optional(),
  doneByName: z.string().nullable().optional(),
  doneAt: z.string().nullable().optional(),
  doneHow: z.enum(DONE_HOWS).nullable().optional(),
  /** Where it was fixed, when not on this sheet: "M-102, issued 9 Dec". */
  doneIn: z.string().nullable().optional(),
  sentAt: z.string().nullable().optional(),
  change: changeFactsSchema.nullable().optional(),
  notedBy: z.array(z.object({ personId: z.string(), name: z.string().nullable(), notedAt: z.string() })).optional(),
}
