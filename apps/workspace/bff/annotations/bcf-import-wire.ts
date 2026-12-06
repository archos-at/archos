import { z } from 'zod'

export const BCF_IMPORT_NOTE_KEYS = ['type', 'status', 'assignee', 'due', 'missing', 'cut', 'selectionCut', 'planesCut', 'snapshot', 'repliesCut', 'statusKept', 'viewsCut'] as const

export const bcfImportNoteSchema = z.object({
  key: z.enum(BCF_IMPORT_NOTE_KEYS),
  value: z.string().optional(),
  count: z.number().int().optional(),
})
export type BcfImportNote = z.infer<typeof bcfImportNoteSchema>

export const BCF_SOURCE_WORD_KEYS = ['type', 'status', 'assignee', 'due'] as const

export const bcfSourceWordSchema = z.object({ key: z.enum(BCF_SOURCE_WORD_KEYS), value: z.string() })
export type BcfSourceWord = z.infer<typeof bcfSourceWordSchema>

/** Who wrote a topic in the other tool, when, and the words of the file the mark could not take as they were. */
export const importedTopicSchema = z.object({ author: z.string().nullable(), date: z.string().nullable(), words: z.array(bcfSourceWordSchema) })

export const BCF_IMPORT_OUTCOMES = ['created', 'updated', 'unchanged', 'skipped', 'failed'] as const
export const BCF_IMPORT_REASONS = ['duplicate_in_file', 'no_view', 'not_on_a_view', 'bad_xml', 'no_topic', 'error'] as const

export const bcfImportTopicSchema = z.object({
  guid: z.string(),
  outcome: z.enum(BCF_IMPORT_OUTCOMES),
  reason: z.enum(BCF_IMPORT_REASONS).optional(),
  annotationId: z.string().optional(),
  number: z.number().int().optional(),
  replies: z.number().int().optional(),
  views: z.number().int().optional(),
  status: z.enum(['open', 'resolved', 'dismissed']).nullable().optional(),
  assigneeUserId: z.string().nullable().optional(),
  notes: z.array(bcfImportNoteSchema),
})
export type BcfImportTopic = z.infer<typeof bcfImportTopicSchema>

export const bcfImportResultSchema = z.object({
  importId: z.string(),
  version: z.string().nullable(),
  otherModel: z.boolean().describe('The file names another IFC project than this model.'),
  topics: z.array(bcfImportTopicSchema),
  counts: z.object({
    created: z.number().int(),
    updated: z.number().int(),
    unchanged: z.number().int(),
    skipped: z.number().int(),
    failed: z.number().int(),
  }),
})
export type BcfImportResult = z.infer<typeof bcfImportResultSchema>
