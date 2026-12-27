import { z } from 'zod'
import { MAX_DOCUMENT_NAME_LENGTH } from './display-name'
import { nameConflictResolutionSchema } from './name-conflict'
import { documentSummaryFilterSchema } from './list-query'
import { shelfSelectorFields } from './shelf-scope'
import { MAX_TAGS, MAX_TOPICS, MAX_TOPIC_LENGTH } from './tag-vocabulary'
import type { RevisionBasis, RevisionDoubt, RevisionLinks } from './revision-links'

export const renameDocumentSchema = z.object({
  displayName: z.string().max(MAX_DOCUMENT_NAME_LENGTH).nullable(),
  onConflict: nameConflictResolutionSchema
    .extract(['keep_both'])
    .optional()
    .describe('When another document in the folder has the name: `keep_both` takes the next free one („Besprechung 2“). Without it the rename is refused.'),
})

export const moveDocumentSchema = z.object({
  folderId: z.guid().nullable(),
  onConflict: nameConflictResolutionSchema.optional(),
  expectedFolderId: z.guid().nullable().optional().describe('Where the document is believed to be: a document moved elsewhere since is left there and the move refused.'),
})

export const updateTagsSchema = z.object({
  tags: z.array(z.string().min(1).max(128)).max(MAX_TAGS),
  topics: z.array(z.string().min(1).max(MAX_TOPIC_LENGTH)).max(MAX_TOPICS).optional(),
})

export const revisionLinkSchema = z.object({
  older: z.guid(),
  linked: z.boolean(),
  reopen: z
    .boolean()
    .optional()
    .describe('With `linked: false`: undo. Takes back the link or the refusal, and the pair is asked about again; without it the pair is refused for good.'),
})

export const REVISION_QUESTION_ANSWERS = ['yes', 'no', 'reversed'] as const

export const revisionQuestionAnswerSchema = z.object({
  older: z.guid().describe('The earlier revision the question named (older.id from document-revision-get `view: question`); a question that names another one now answers 409.'),
  answer: z.enum(REVISION_QUESTION_ANSWERS).describe(
    'yes links every pair of the question. no refuses the pairs of this sheet, which are not asked again; other sheets of the upload stay open. ' +
      'reversed, only where the question is `reversible`: the same sheet, but `older` is the newer state.',
  ),
})
export type RevisionQuestionAnswerInput = z.infer<typeof revisionQuestionAnswerSchema>

export interface RevisionQuestionPair {
  newerId: string
  olderId: string
}

export interface RevisionQuestion {
  older: { id: string; filename: string }
  /** `upload`: the person chose `older` at the upload, and that link did not go through. */
  basis: RevisionBasis | 'upload'
  reason: string
  doubts: RevisionDoubt[]
  reversible: boolean
  series: RevisionQuestionSeries[]
  sheets: RevisionQuestionPair[]
}

export interface RevisionQuestionSeries {
  number: string | null
  title: string | null
  count: number
  newest: { id: string; filename: string; index: string | null }
}

export interface RevisionQuestionAnswer {
  answer: RevisionQuestionAnswerInput['answer']
  answered: RevisionQuestionPair[]
  skipped: Array<RevisionQuestionPair & { reason: string }>
  revisions: Array<{ id: string; revision: RevisionLinks | null }>
}

export const documentFileQuerySchema = z.object({
  versionId: z
    .string()
    .optional()
    .describe('A published or superseded version, from document-version-get `view: list`.'),
  download: z.string().max(8).optional(),
  form: z
    .enum(['pages', 'original'])
    .optional()
    .describe(
      'pages: what the viewer draws, a PDF or a picture (the default of a direct call). original: the stored file itself, ' +
        'an .xlsx as .xlsx (the default in a script-run script). No effect with versionId.'
    ),
})

export const documentDownloadQuerySchema = z.object({
  format: z
    .enum(['pdf'])
    .optional()
    .describe(
      'pdf: the PDF the product renders from an office document or a DXF drawing (a DXF at a standard scale), ' +
        'instead of the original file. A stored PDF is itself. 415 for any other file.'
    ),
  redirect: z
    .literal('1')
    .optional()
    .describe('1: answer with a redirect to the presigned URL instead of JSON, for a file dragged out of the browser.'),
})

export const documentSummaryQuerySchema = documentSummaryFilterSchema.extend(shelfSelectorFields)
